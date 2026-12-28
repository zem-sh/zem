use crate::Session;
use anyhow::Result;
use sqlx::Row;

use super::{session_from_row, Database};

impl Database {
    /// Insert or update a session. Callers updating an existing session must
    /// carry `temp_cwd` through (clone the session from the DB first); the
    /// dedicated [`Database::set_session_temp_cwd`] is the only place that
    /// should write the dynamic working directory.
    pub async fn upsert_session(&self, session: &Session) -> Result<Session> {
        if session.id == 0 {
            let mut tx = self.pool.begin().await?;
            let row = sqlx::query(
                "INSERT INTO sessions (name, cwd, base_directory, icon, position, pinned, active_environment_id, temp_cwd, color, default_layout_type) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) RETURNING id, name, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id, default_layout_type",
            )
            .bind(session.name.as_str())
            .bind(session.cwd.as_deref())
            .bind(session.base_directory.as_deref())
            .bind(session.icon.as_deref())
            .bind(session.position as i32)
            .bind(session.pinned)
            .bind(session.active_environment_id)
            .bind(session.temp_cwd.as_deref())
            .bind(session.color.as_deref())
            .bind(session.default_layout_type.as_deref())
            .fetch_one(&mut *tx)
            .await?;
            let id: i32 = row.get(0);
            sqlx::query("INSERT INTO environments (session_id, name) VALUES (?1, 'development')")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO tabs (session_id, name, position) VALUES (?1, 'Tab #1', 0)")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            // The session's first tab is its focused tab.
            sqlx::query("UPDATE sessions SET focused_tab_id = (SELECT id FROM tabs WHERE session_id = ?1 ORDER BY position LIMIT 1) WHERE id = ?1")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            Ok(self
                .get_session(id)
                .await?
                .unwrap_or_else(|| session.clone()))
        } else {
            let row = sqlx::query(
                "UPDATE sessions SET name = ?1, cwd = ?2, base_directory = ?3, icon = ?4, position = ?5, pinned = ?6, active_environment_id = ?7, temp_cwd = ?8, color = ?9, default_layout_type = ?10 WHERE id = ?11 RETURNING id, name, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id, default_layout_type",
            )
            .bind(session.name.as_str())
            .bind(session.cwd.as_deref())
            .bind(session.base_directory.as_deref())
            .bind(session.icon.as_deref())
            .bind(session.position as i32)
            .bind(session.pinned)
            .bind(session.active_environment_id)
            .bind(session.temp_cwd.as_deref())
            .bind(session.color.as_deref())
            .bind(session.default_layout_type.as_deref())
            .bind(session.id)
            .fetch_optional(&self.pool)
            .await?;
            match row {
                Some(row) => Ok(session_from_row(&row)?),
                None => Ok(session.clone()),
            }
        }
    }

    pub async fn get_session(&self, id: i32) -> Result<Option<Session>> {
        let row = sqlx::query("SELECT id, name, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id, default_layout_type FROM sessions WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(session_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_sessions(&self) -> Result<Vec<Session>> {
        let rows = sqlx::query("SELECT id, name, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id, default_layout_type FROM sessions ORDER BY position")
            .fetch_all(&self.pool)
            .await?;
        let mut sessions = Vec::new();
        for row in rows {
            sessions.push(session_from_row(&row)?);
        }
        Ok(sessions)
    }

    /// Sessions whose active environment is the given one — the sessions whose
    /// resolved variables change when that environment goes away.
    pub async fn session_ids_with_active_environment(
        &self,
        environment_id: i32,
    ) -> Result<Vec<i32>> {
        let rows = sqlx::query("SELECT id FROM sessions WHERE active_environment_id = ?1")
            .bind(environment_id)
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.iter().map(|row| row.get::<i32, _>(0)).collect())
    }

    /// Record the tab a session has focused. Focus is stored on the session so
    /// switching sessions restores the tab the user left it on.
    pub async fn set_focused_tab(&self, session_id: i32, tab_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE sessions SET focused_tab_id = ?1 WHERE id = ?2")
            .bind(tab_id)
            .bind(session_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Record the dynamically-set working directory for a session (e.g. the
    /// cwd a terminal pane navigated to). Resolution prefers the manual `cwd`
    /// when present and falls back to this `temp_cwd` otherwise.
    pub async fn set_session_temp_cwd(&self, session_id: i32, cwd: &str) -> Result<()> {
        sqlx::query("UPDATE sessions SET temp_cwd = ?1 WHERE id = ?2")
            .bind(cwd)
            .bind(session_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn delete_session(&self, id: i32) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id IN (SELECT id FROM tabs WHERE session_id = ?1))",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM sessions WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
