use anyhow::{Context, Result};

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
    ) -> Result<Notification> {
        let id: i32 = sqlx::query_scalar(
            "INSERT INTO notifications (title, body, level, source, scope_type, scope_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id",
        )
        .bind(title)
        .bind(body)
        .bind(level)
        .bind(source)
        .bind(scope_type)
        .bind(scope_id)
        .fetch_one(&self.pool)
        .await?;
        let row = sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE id = ?1")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .context("failed to fetch inserted notification")?;
        let notification = notification_from_row(&row)?;
        let _ = self.notification_tx.send(notification.clone());
        Ok(notification)
    }

    pub async fn list_notifications(
        &self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let rows = match (scope_type, scope_id, unread_only) {
            (Some(st), Some(si), Some(true)) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND scope_id = ?2 AND read = FALSE ORDER BY created_at DESC")
                    .bind(st)
                    .bind(si)
                    .fetch_all(&self.pool)
                    .await?
            }
            (Some(st), Some(si), _) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND scope_id = ?2 ORDER BY created_at DESC")
                    .bind(st)
                    .bind(si)
                    .fetch_all(&self.pool)
                    .await?
            }
            (Some(st), None, Some(true)) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND read = FALSE ORDER BY created_at DESC")
                    .bind(st)
                    .fetch_all(&self.pool)
                    .await?
            }
            (Some(st), None, _) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 ORDER BY created_at DESC")
                    .bind(st)
                    .fetch_all(&self.pool)
                    .await?
            }
            (None, Some(si), Some(true)) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_id = ?1 AND read = FALSE ORDER BY created_at DESC")
                    .bind(si)
                    .fetch_all(&self.pool)
                    .await?
            }
            (None, Some(si), _) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_id = ?1 ORDER BY created_at DESC")
                    .bind(si)
                    .fetch_all(&self.pool)
                    .await?
            }
            (None, None, Some(true)) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE read = FALSE ORDER BY created_at DESC")
                    .fetch_all(&self.pool)
                    .await?
            }
            (None, None, _) => {
                sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications ORDER BY created_at DESC")
                    .fetch_all(&self.pool)
                    .await?
            }
        };
        let mut notifications = Vec::new();
        for row in rows {
            notifications.push(notification_from_row(&row)?);
        }
        Ok(notifications)
    }

    pub async fn get_notification(&self, id: i32) -> Result<Option<Notification>> {
        let row = sqlx::query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(notification_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn mark_notification_read(&self, id: i32) -> Result<()> {
        sqlx::query("UPDATE notifications SET read = TRUE WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM notifications WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}
