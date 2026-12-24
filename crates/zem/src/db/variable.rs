use crate::Variable;
use anyhow::{Context as _, Result};

use crate::util::time::now_rfc3339;

use super::{variable_from_row, Database};

impl Database {
    pub async fn list_variables(
        &self,
        session_id: i32,
        environment: Option<&str>,
    ) -> Result<Vec<Variable>> {
        let rows = sqlx::query(
            "SELECT e.key, e.value, en.name, e.created_at, e.updated_at FROM env e JOIN environments en ON e.environment_id = en.id WHERE en.session_id = ?1 AND (?2 IS NULL OR en.name = ?2) ORDER BY en.name, e.key",
        )
        .bind(session_id)
        .bind(environment)
        .fetch_all(&self.pool)
        .await?;
        let mut vars = Vec::new();
        for row in rows {
            vars.push(variable_from_row(&row)?);
        }
        Ok(vars)
    }

    pub async fn get_variable(
        &self,
        session_id: i32,
        environment: &str,
        key: &str,
    ) -> Result<Option<Variable>> {
        let row = sqlx::query(
            "SELECT e.key, e.value, en.name, e.created_at, e.updated_at FROM env e JOIN environments en ON e.environment_id = en.id WHERE en.session_id = ?1 AND en.name = ?2 AND e.key = ?3",
        )
        .bind(session_id)
        .bind(environment)
        .bind(key)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(variable_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn set_variable(
        &self,
        session_id: i32,
        environment: &str,
        key: &str,
        value: &str,
    ) -> Result<Variable> {
        let env_record = self.get_or_create_default_env(session_id).await?;
        let env_id = if environment == "development" {
            env_record.id
        } else {
            match self
                .get_environment_by_name(session_id, environment)
                .await?
            {
                Some(e) => e.id,
                None => self.create_environment(session_id, environment).await?.id,
            }
        };
        sqlx::query(
            "INSERT INTO env (environment_id, key, value) VALUES (?1, ?2, ?3) ON CONFLICT(environment_id, key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')",
        )
        .bind(env_id)
        .bind(key)
        .bind(value)
        .execute(&self.pool)
        .await?;
        let result = self.get_variable(session_id, environment, key).await?;
        Ok(result.unwrap_or(Variable {
            key: key.to_string(),
            value: value.to_string(),
            environment: environment.to_string(),
            created_at: now_rfc3339(),
            updated_at: now_rfc3339(),
        }))
    }

    pub async fn remove_variable(
        &self,
        session_id: i32,
        environment: &str,
        key: &str,
    ) -> Result<()> {
        sqlx::query(
            "DELETE FROM env WHERE environment_id = (SELECT id FROM environments WHERE session_id = ?1 AND name = ?2) AND key = ?3",
        )
        .bind(session_id)
        .bind(environment)
        .bind(key)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Environment name a session resolves to: its active environment, or the
    /// `development` default when none is set.
    pub async fn resolve_environment_for_session(&self, session_id: i32) -> Result<String> {
        let session = self
            .get_session(session_id)
            .await?
            .context("session not found")?;
        if let Some(env_id) = session.active_environment_id {
            let row: Option<(String,)> =
                sqlx::query_as("SELECT name FROM environments WHERE id = ?1 AND session_id = ?2")
                    .bind(env_id)
                    .bind(session_id)
                    .fetch_optional(self.pool())
                    .await?;
            if let Some((name,)) = row {
                return Ok(name);
            }
        }
        Ok("development".to_string())
    }

    pub async fn resolve_variable(
        &self,
        session_id: i32,
        environment: &str,
    ) -> Result<std::collections::HashMap<String, String>> {
        let vars = self.list_variables(session_id, Some(environment)).await?;
        let map = vars.into_iter().map(|v| (v.key, v.value)).collect();
        Ok(map)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use crate::types::Session;

    /// Unique temp DB per call so parallel tests don't share a file.
    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_variable_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    async fn seed_session(db: &Database) -> crate::types::Session {
        let mut session = Session::new("P".to_string());
        db.upsert_session(&mut session).await.unwrap()
    }

    #[tokio::test]
    async fn environment_falls_back_to_development_without_active_env() {
        let db = test_db().await;
        let session = seed_session(&db).await;
        let name = db
            .resolve_environment_for_session(session.id)
            .await
            .unwrap();
        assert_eq!(name, "development");
    }

    #[tokio::test]
    async fn environment_resolves_to_session_active_env() {
        let db = test_db().await;
        let session = seed_session(&db).await;
        let env = db.create_environment(session.id, "staging").await.unwrap();
        let mut session = session.clone();
        session.active_environment_id = Some(env.id);
        db.upsert_session(&mut session).await.unwrap();
        let name = db
            .resolve_environment_for_session(session.id)
            .await
            .unwrap();
        assert_eq!(name, "staging");
    }

    #[tokio::test]
    async fn environment_falls_back_when_active_env_deleted() {
        let db = test_db().await;
        let session = seed_session(&db).await;
        let env = db.create_environment(session.id, "staging").await.unwrap();
        let mut session = session.clone();
        session.active_environment_id = Some(env.id);
        db.upsert_session(&mut session).await.unwrap();
        db.delete_environment(env.id).await.unwrap();
        let name = db
            .resolve_environment_for_session(session.id)
            .await
            .unwrap();
        assert_eq!(name, "development");
    }

    #[tokio::test]
    async fn resolve_variable_returns_only_requested_environment() {
        let db = test_db().await;
        let session = seed_session(&db).await;
        db.set_variable(session.id, "development", "A", "dev-a")
            .await
            .unwrap();
        db.set_variable(session.id, "staging", "A", "staging-a")
            .await
            .unwrap();
        let dev = db
            .resolve_variable(session.id, "development")
            .await
            .unwrap();
        assert_eq!(dev.get("A").unwrap(), "dev-a");
        let staging = db.resolve_variable(session.id, "staging").await.unwrap();
        assert_eq!(staging.get("A").unwrap(), "staging-a");
    }
}
