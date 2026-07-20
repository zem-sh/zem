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
    ) -> Result<Notification> {
        let row = sqlx::query(
            "INSERT INTO notifications (title, body, level, source, scope_type, scope_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id, title, body, level, source, scope_type, scope_id, read, created_at",
        )
        .bind(title)
        .bind(body)
        .bind(level)
        .bind(source)
        .bind(scope_type)
        .bind(scope_id)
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
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let mut query = QueryBuilder::new(
            "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE 1=1"
        );

        if let Some(st) = scope_type {
            query.push(" AND scope_type = ").push_bind(st);
        }
        if let Some(si) = scope_id {
            query.push(" AND scope_id = ").push_bind(si);
        }
        if unread_only == Some(true) {
            query.push(" AND read = FALSE");
        }
        query.push(" ORDER BY created_at DESC");

        let rows = query.build_query_as::<(i32, String, String, String, String, String, Option<i32>, bool, String)>()
            .fetch_all(&self.pool)
            .await?;

        let notifications: Vec<Notification> = rows.into_iter().map(|row| Notification {
            id: row.0,
            title: row.1,
            body: row.2,
            level: row.3,
            source: row.4,
            scope_type: row.5,
            scope_id: row.6,
            read: row.7,
            created_at: row.8,
        }).collect();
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
