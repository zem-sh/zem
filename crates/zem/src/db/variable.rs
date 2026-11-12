use crate::Variable;
use anyhow::Result;

use crate::util::time::now_rfc3339;

use super::{variable_from_row, Database};

impl Database {
    pub async fn list_variables(
        &self,
        project_id: i32,
        environment: Option<&str>,
    ) -> Result<Vec<Variable>> {
        let rows = sqlx::query(
            "SELECT e.key, e.value, en.name, e.created_at, e.updated_at FROM env e JOIN environments en ON e.environment_id = en.id WHERE en.project_id = ?1 AND (?2 IS NULL OR en.name = ?2) ORDER BY en.name, e.key",
        )
        .bind(project_id)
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
        project_id: i32,
        environment: &str,
        key: &str,
    ) -> Result<Option<Variable>> {
        let row = sqlx::query(
            "SELECT e.key, e.value, en.name, e.created_at, e.updated_at FROM env e JOIN environments en ON e.environment_id = en.id WHERE en.project_id = ?1 AND en.name = ?2 AND e.key = ?3",
        )
        .bind(project_id)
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
        project_id: i32,
        environment: &str,
        key: &str,
        value: &str,
    ) -> Result<Variable> {
        let env_record = self.get_or_create_default_env(project_id).await?;
        let env_id = if environment == "development" {
            env_record.id
        } else {
            match self
                .get_environment_by_name(project_id, environment)
                .await?
            {
                Some(e) => e.id,
                None => self.create_environment(project_id, environment).await?.id,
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
        let result = self.get_variable(project_id, environment, key).await?;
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
        project_id: i32,
        environment: &str,
        key: &str,
    ) -> Result<()> {
        sqlx::query(
            "DELETE FROM env WHERE environment_id = (SELECT id FROM environments WHERE project_id = ?1 AND name = ?2) AND key = ?3",
        )
        .bind(project_id)
        .bind(environment)
        .bind(key)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn resolve_variable(
        &self,
        project_id: i32,
        environment: &str,
    ) -> Result<std::collections::HashMap<String, String>> {
        let vars = self.list_variables(project_id, Some(environment)).await?;
        let map = vars.into_iter().map(|v| (v.key, v.value)).collect();
        Ok(map)
    }
}
