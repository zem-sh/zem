use anyhow::{Context, Result};
use sqlx::QueryBuilder;

use super::{notification_from_row, Database, Notification};

impl Database {
    pub async fn push_notification(
        &self,
        title: &str,
        body: &str,
        level: &str,
        source: &str,
        scope_type: &str,
        scope_id: Option<i32>,
        for_user: Option<&str>,
        silent: bool,
        action: Option<&str>,
    ) -> Result<Notification> {
        let row = sqlx::query(
            "INSERT INTO notifications (title, body, level, source, scope_type, scope_id, for_user, silent, action) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) RETURNING id, title, body, level, source, scope_type, scope_id, for_user, read_by, silent, action, created_at",
        )
        .bind(title)
        .bind(body)
        .bind(level)
        .bind(source)
        .bind(scope_type)
        .bind(scope_id)
        .bind(for_user)
        .bind(silent)
        .bind(action)
        .fetch_one(&self.pool)
        .await
        .context("failed to insert notification")?;
        let notification = notification_from_row(&row)?;
        let _ = self.notification_tx.send(notification.clone());
        Ok(notification)
    }

    pub async fn list_notifications(
        &self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        for_user: Option<&str>,
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let mut query = QueryBuilder::new(
            "SELECT id, title, body, level, source, scope_type, scope_id, for_user, read_by, silent, action, created_at FROM notifications WHERE 1=1"
        );

        if let Some(st) = scope_type {
            query.push(" AND scope_type = ").push_bind(st);
        }
        if let Some(si) = scope_id {
            query.push(" AND scope_id = ").push_bind(si);
        }
        if let Some(fu) = for_user {
            query.push(" AND (for_user IS NULL OR EXISTS (SELECT 1 FROM json_each(for_user) WHERE json_each.value = ").push_bind(fu).push("))");
        }
        if unread_only == Some(true) {
            query.push(" AND read = FALSE");
        }
        query.push(" ORDER BY created_at DESC");

        let rows = query
            .build_query_as::<(
                i32,
                String,
                String,
                String,
                String,
                String,
                Option<i32>,
                Option<String>,
                Option<String>,
                bool,
                Option<String>,
                String,
            )>()
            .fetch_all(&self.pool)
            .await?;

        let notifications: Vec<Notification> = rows
            .into_iter()
            .map(|row| Notification {
                id: row.0,
                title: row.1,
                body: row.2,
                level: row.3,
                source: row.4,
                scope_type: row.5,
                scope_id: row.6,
                for_user: row.7,
                read_by: row.8,
                silent: row.9,
                action: row.10,
                created_at: row.11,
            })
            .collect();
        Ok(notifications)
    }

    pub async fn get_notification(&self, id: i32) -> Result<Option<Notification>> {
        let row = sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, for_user, read_by, silent, action, created_at FROM notifications WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(notification_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn mark_notification_read(&self, id: i32, user_uuid: &str) -> Result<()> {
        let path = format!("$.\"{}\"", user_uuid);
        sqlx::query("UPDATE notifications SET read_by = json_set(COALESCE(read_by, '{}'), ?1, 1) WHERE id = ?2")
            .bind(&path)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn mark_all_notifications_read(&self, user_uuid: &str) -> Result<()> {
        let path = format!("$.\"{}\"", user_uuid);
        sqlx::query("UPDATE notifications SET read_by = json_set(COALESCE(read_by, '{}'), ?1, 1)")
            .bind(&path)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn clear_task_notifications(&self, session_id: i32) -> Result<u64> {
        let result = sqlx::query(
            "DELETE FROM notifications WHERE source = 'Tasks' AND json_extract(action, '$.type') = 'task:run' AND json_extract(action, '$.session_id') = ?1 AND NOT EXISTS (SELECT 1 FROM task_runs WHERE task_runs.id = CAST(json_extract(action, '$.run_id') AS INTEGER))",
        )
        .bind(session_id)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected())
    }

    pub async fn remove_notification(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM notifications WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}
