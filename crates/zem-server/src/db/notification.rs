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
        let conn = self.db.connect()?;
        conn.execute("INSERT INTO notifications (title, body, level, source, scope_type, scope_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", (title, body, level, source, scope_type, scope_id)).await?;
        let id = conn.last_insert_rowid() as i32;
        let mut rows = conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE id = ?1", [id]).await?;
        let row = rows
            .next()
            .await?
            .context("failed to fetch inserted notification")?;
        let notification = notification_from_row(row)?;
        let _ = self.notification_tx.send(notification.clone());
        Ok(notification)
    }

    pub async fn list_notifications(
        &self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let conn = self.db.connect()?;
        let mut rows = match (scope_type, scope_id, unread_only) {
            (Some(st), Some(si), Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND scope_id = ?2 AND read = FALSE ORDER BY created_at DESC", (st, si)).await?
            }
            (Some(st), Some(si), _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND scope_id = ?2 ORDER BY created_at DESC", (st, si)).await?
            }
            (Some(st), None, Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND read = FALSE ORDER BY created_at DESC", [st]).await?
            }
            (Some(st), None, _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 ORDER BY created_at DESC", [st]).await?
            }
            (None, Some(si), Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_id = ?1 AND read = FALSE ORDER BY created_at DESC", [si]).await?
            }
            (None, Some(si), _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_id = ?1 ORDER BY created_at DESC", [si]).await?
            }
            (None, None, Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE read = FALSE ORDER BY created_at DESC", ()).await?
            }
            (None, None, _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications ORDER BY created_at DESC", ()).await?
            }
        };
        let mut notifications = Vec::new();
        while let Some(row) = rows.next().await? {
            notifications.push(notification_from_row(row)?);
        }
        Ok(notifications)
    }

    pub async fn get_notification(&self, id: i32) -> Result<Option<Notification>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(notification_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn mark_notification_read(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("UPDATE notifications SET read = TRUE WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM notifications WHERE id = ?1", [id])
            .await?;
        Ok(())
    }
}
