use anyhow::{Context, Result};
use sqlx::{QueryBuilder, Row};

use super::{notification_from_row, Database, Notification};

/// The action stored on a status notification: it opens its pane and carries
/// the `status` marker that identifies the row as this pane's status
/// notification (the one an addon replaces through `notify_status`).
fn status_action(pane_id: i32) -> String {
    serde_json::json!({
        "type": "pane:open",
        "pane_id": pane_id,
        "status": true,
    })
    .to_string()
}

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

    /// Remove the pane's status notification(s) and return the ids removed.
    /// Other notifications tied to the same pane are left untouched.
    pub async fn remove_status_notifications(&self, pane_id: i32) -> Result<Vec<i32>> {
        let rows = sqlx::query(
            "DELETE FROM notifications WHERE json_extract(CASE WHEN json_valid(action) THEN action END, '$.status') = 1 AND json_extract(CASE WHEN json_valid(action) THEN action END, '$.pane_id') = ?1 RETURNING id",
        )
        .bind(pane_id)
        .fetch_all(&self.pool)
        .await
        .context("failed to remove status notifications")?;
        rows.iter()
            .map(|row| row.try_get::<i32, _>(0).context("expected notification id"))
            .collect()
    }

    /// Sweep notifications whose pane is gone. The `panes` delete trigger
    /// covers every pane delete from now on; this catches rows left behind by
    /// panes deleted before the trigger existed.
    pub async fn remove_orphaned_pane_notifications(&self) -> Result<u64> {
        let result = sqlx::query(
            "DELETE FROM notifications WHERE json_extract(CASE WHEN json_valid(action) THEN action END, '$.pane_id') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM panes WHERE panes.id = json_extract(CASE WHEN json_valid(action) THEN action END, '$.pane_id'))",
        )
        .execute(&self.pool)
        .await
        .context("failed to sweep orphaned pane notifications")?;
        Ok(result.rows_affected())
    }

    /// Replace the pane's status notification: the previous one is removed and
    /// the new one inserted in a single transaction, so a pane never holds more
    /// than one status notification. Returns the removed ids and the new
    /// notification.
    pub async fn replace_status_notification(
        &self,
        pane_id: i32,
        title: &str,
        body: &str,
        level: &str,
        silent: bool,
    ) -> Result<(Vec<i32>, Notification)> {
        let mut tx = self
            .pool
            .begin()
            .await
            .context("failed to open notification transaction")?;

        let removed = sqlx::query(
            "DELETE FROM notifications WHERE json_extract(CASE WHEN json_valid(action) THEN action END, '$.status') = 1 AND json_extract(CASE WHEN json_valid(action) THEN action END, '$.pane_id') = ?1 RETURNING id",
        )
        .bind(pane_id)
        .fetch_all(&mut *tx)
        .await
        .context("failed to remove previous status notification")?;

        let row = sqlx::query(
            "INSERT INTO notifications (title, body, level, source, scope_type, scope_id, for_user, silent, action) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) RETURNING id, title, body, level, source, scope_type, scope_id, for_user, read_by, silent, action, created_at",
        )
        .bind(title)
        .bind(body)
        .bind(level)
        .bind("")
        .bind("global")
        .bind(None::<i32>)
        .bind(None::<String>)
        .bind(silent)
        .bind(status_action(pane_id))
        .fetch_one(&mut *tx)
        .await
        .context("failed to insert status notification")?;

        tx.commit()
            .await
            .context("failed to commit status notification")?;

        let removed = removed
            .iter()
            .map(|row| row.try_get::<i32, _>(0).context("expected notification id"))
            .collect::<Result<Vec<i32>>>()?;
        let notification = notification_from_row(&row)?;
        let _ = self.notification_tx.send(notification.clone());
        Ok((removed, notification))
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

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh temp database opened through `open_database`, so the pane-delete
    /// trigger exists exactly as it does for the running server.
    async fn test_db() -> (Database, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "zem-test-pane-notifications-{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = crate::db::open_database(&path)
            .await
            .expect("open test database");
        (db, path)
    }

    /// A session with its auto-created tab and two panes in it:
    /// `(tab_id, pane_id, other_pane_id)`.
    async fn fixture(db: &Database) -> (i32, i32, i32) {
        let session = db
            .upsert_session(&crate::Session::new("pane-notifications".to_string()))
            .await
            .expect("upsert session");
        let tab = db
            .list_tabs(session.id)
            .await
            .expect("list tabs")
            .into_iter()
            .next()
            .expect("auto-created tab");
        let pane = db
            .upsert_pane(&crate::Pane::new(
                tab.id,
                "terminal".to_string(),
                "Terminal".to_string(),
            ))
            .await
            .expect("upsert pane");
        let other = db
            .upsert_pane(&crate::Pane::new(
                tab.id,
                "terminal".to_string(),
                "Second".to_string(),
            ))
            .await
            .expect("upsert second pane");
        (tab.id, pane.id, other.id)
    }

    /// The action a plain (non-status) notification carries when it is about a
    /// pane.
    fn pane_action(pane_id: i32) -> String {
        serde_json::json!({ "type": "pane:open", "pane_id": pane_id }).to_string()
    }

    async fn titles(db: &Database) -> Vec<String> {
        db.list_notifications(None, None, None, None)
            .await
            .expect("list notifications")
            .into_iter()
            .map(|n| n.title)
            .collect()
    }

    fn remove_db_files(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }

    /// Deleting a pane takes every notification about it with it — status and
    /// plain alike — while notifications of other panes and notifications that
    /// are not about a pane survive.
    #[tokio::test]
    async fn deleting_a_pane_removes_every_notification_about_it() {
        let (db, path) = test_db().await;
        let (_tab_id, pane_id, other_id) = fixture(&db).await;

        db.replace_status_notification(pane_id, "Agent waiting", "", "warning", true)
            .await
            .expect("status notification");
        db.push_notification(
            "Build log",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            Some(&pane_action(pane_id)),
        )
        .await
        .expect("plain pane notification");
        db.replace_status_notification(other_id, "Other pane", "", "info", true)
            .await
            .expect("other pane status notification");
        db.push_notification(
            "Unrelated",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            None,
        )
        .await
        .expect("unrelated notification");

        sqlx::query("DELETE FROM panes WHERE id = ?1")
            .bind(pane_id)
            .execute(db.pool())
            .await
            .expect("delete pane");

        let titles = titles(&db).await;
        assert_eq!(titles.len(), 2, "got: {titles:?}");
        assert!(titles.contains(&"Other pane".to_string()));
        assert!(titles.contains(&"Unrelated".to_string()));

        remove_db_files(&path);
    }

    /// A tab delete cascades to its panes, and the trigger fires for those too.
    #[tokio::test]
    async fn deleting_a_tab_removes_notifications_of_its_panes() {
        let (db, path) = test_db().await;
        let (tab_id, pane_id, other_id) = fixture(&db).await;

        db.replace_status_notification(pane_id, "Agent waiting", "", "warning", true)
            .await
            .expect("status notification");
        db.push_notification(
            "Build log",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            Some(&pane_action(other_id)),
        )
        .await
        .expect("plain pane notification");
        db.push_notification(
            "Unrelated",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            None,
        )
        .await
        .expect("unrelated notification");

        db.delete_tab(tab_id).await.expect("delete tab");

        assert_eq!(titles(&db).await, vec!["Unrelated".to_string()]);

        remove_db_files(&path);
    }

    /// Rows written before the trigger existed are swept: a notification whose
    /// pane is gone goes, one whose pane still exists stays.
    #[tokio::test]
    async fn orphan_sweep_removes_notifications_for_panes_that_are_gone() {
        let (db, path) = test_db().await;
        let (_tab_id, pane_id, _other_id) = fixture(&db).await;

        db.replace_status_notification(pane_id, "Kept", "", "info", true)
            .await
            .expect("status notification");
        db.push_notification(
            "Stale",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            Some(&pane_action(999_999)),
        )
        .await
        .expect("notification for a pane that never existed");
        db.push_notification(
            "No pane", "", "info", "test", "global", None, None, true, None,
        )
        .await
        .expect("unrelated notification");

        assert_eq!(db.remove_orphaned_pane_notifications().await.unwrap(), 1);

        let titles = titles(&db).await;
        assert_eq!(titles.len(), 2, "got: {titles:?}");
        assert!(titles.contains(&"Kept".to_string()));
        assert!(titles.contains(&"No pane".to_string()));

        remove_db_files(&path);
    }

    /// `action` is free-form text, and `json_extract` raises "malformed JSON"
    /// on a row that is not JSON. Such a row must never break a status
    /// replacement, the sweep, or — worst of all — the pane delete itself.
    #[tokio::test]
    async fn a_non_json_action_never_breaks_pane_cleanup() {
        let (db, path) = test_db().await;
        let (_tab_id, pane_id, _other_id) = fixture(&db).await;

        db.push_notification(
            "Plain text action",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            Some("not json at all"),
        )
        .await
        .expect("notification with a non-JSON action");

        let (_, first) = db
            .replace_status_notification(pane_id, "Agent waiting", "", "warning", true)
            .await
            .expect("status notification");
        let (removed, _) = db
            .replace_status_notification(pane_id, "Agent working", "", "info", true)
            .await
            .expect("replace status notification");
        assert_eq!(removed, vec![first.id]);
        assert_eq!(db.remove_orphaned_pane_notifications().await.unwrap(), 0);

        sqlx::query("DELETE FROM panes WHERE id = ?1")
            .bind(pane_id)
            .execute(db.pool())
            .await
            .expect("pane delete must not fail on a non-JSON action");

        assert_eq!(titles(&db).await, vec!["Plain text action".to_string()]);

        remove_db_files(&path);
    }
}
