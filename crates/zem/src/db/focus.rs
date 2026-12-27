use anyhow::{Context, Result};
use sqlx::Row;

use super::Database;

/// Result of focusing a pane: the tab revision plus the acknowledgement work
/// that focus implies. All three rows are committed together so a focus never
/// leaves a status marker behind on a failed request.
pub(crate) struct FocusUpdate {
    pub revision: i64,
    pub changed: bool,
    pub cleared_done: bool,
    pub removed_notifications: Vec<i32>,
}

impl Database {
    /// Persist focus for a pane that belongs to `tab_id`. Returns `None` when
    /// either the tab or the pane membership does not exist.
    pub(crate) async fn focus_pane(
        &self,
        tab_id: i32,
        pane_id: i32,
    ) -> Result<Option<FocusUpdate>> {
        let mut tx = self
            .pool
            .begin()
            .await
            .context("failed to open focus transaction")?;

        let row = sqlx::query(
            "SELECT t.focused_pane_id, t.layout_revision
             FROM tabs t
             JOIN panes p ON p.tab_id = t.id
             WHERE t.id = ?1 AND p.id = ?2",
        )
        .bind(tab_id)
        .bind(pane_id)
        .fetch_optional(&mut *tx)
        .await
        .context("failed to read tab focus")?;

        let Some(row) = row else {
            tx.rollback().await?;
            return Ok(None);
        };

        let current: Option<i32> = row.try_get(0)?;
        let mut revision: i64 = row.try_get(1)?;
        let changed = current != Some(pane_id);
        if changed {
            revision = sqlx::query_scalar(
                "UPDATE tabs
                 SET focused_pane_id = ?1, layout_revision = layout_revision + 1
                 WHERE id = ?2
                 RETURNING layout_revision",
            )
            .bind(pane_id)
            .bind(tab_id)
            .fetch_one(&mut *tx)
            .await
            .context("failed to update tab focus")?;
        }

        let cleared_done =
            sqlx::query("UPDATE panes SET status = 'idle' WHERE id = ?1 AND status = 'done'")
                .bind(pane_id)
                .execute(&mut *tx)
                .await
                .context("failed to clear pane acknowledgement")?
                .rows_affected()
                > 0;

        let rows = sqlx::query(
            "DELETE FROM notifications
             WHERE json_extract(CASE WHEN json_valid(action) THEN action END, '$.status') = 1
               AND json_extract(CASE WHEN json_valid(action) THEN action END, '$.pane_id') = ?1
             RETURNING id",
        )
        .bind(pane_id)
        .fetch_all(&mut *tx)
        .await
        .context("failed to remove status notifications")?;

        let mut removed_notifications = Vec::with_capacity(rows.len());
        for row in rows {
            removed_notifications.push(row.try_get::<i32, _>(0)?);
        }

        tx.commit().await?;
        Ok(Some(FocusUpdate {
            revision,
            changed,
            cleared_done,
            removed_notifications,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{Pane, Session};

    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_focus_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    async fn seed_tab(db: &Database) -> (i32, i32) {
        let mut session = Session::new("focus".to_string());
        let session = db.upsert_session(&mut session).await.unwrap();
        let tab = db.create_tab(session.id, "Tab", None).await.unwrap();
        (session.id, tab.id)
    }

    async fn add_pane(db: &Database, tab_id: i32, name: &str) -> i32 {
        let mut pane = Pane::new(tab_id, "terminal".into(), name.into());
        db.upsert_pane(&mut pane).await.unwrap().id
    }

    #[tokio::test]
    async fn focus_is_idempotent_but_still_acknowledges_status() {
        let db = test_db().await;
        let (_session_id, tab_id) = seed_tab(&db).await;
        let first = add_pane(&db, tab_id, "first").await;
        let second = add_pane(&db, tab_id, "second").await;
        let start = db.get_tab(tab_id).await.unwrap().unwrap().layout_revision;

        let changed = db.focus_pane(tab_id, first).await.unwrap().unwrap();
        assert!(changed.changed);
        assert_eq!(changed.revision, start + 1);
        assert!(!changed.cleared_done);

        sqlx::query("UPDATE panes SET status = 'done' WHERE id = ?1")
            .bind(first)
            .execute(db.pool())
            .await
            .unwrap();
        db.replace_status_notification(first, "Finished", "done", "info", true)
            .await
            .unwrap();

        let acknowledged = db.focus_pane(tab_id, first).await.unwrap().unwrap();
        assert!(!acknowledged.changed);
        assert_eq!(acknowledged.revision, changed.revision);
        assert!(acknowledged.cleared_done);
        assert_eq!(acknowledged.removed_notifications.len(), 1);
        assert_eq!(
            db.get_pane(first)
                .await
                .unwrap()
                .unwrap()
                .status
                .to_string(),
            "idle"
        );
        assert!(db
            .list_notifications(None, None, None, None)
            .await
            .unwrap()
            .is_empty());

        let moved = db.focus_pane(tab_id, second).await.unwrap().unwrap();
        assert!(moved.changed);
        assert_eq!(moved.revision, changed.revision + 1);
    }

    #[tokio::test]
    async fn focus_rejects_panes_from_another_tab() {
        let db = test_db().await;
        let (session_id, first_tab) = seed_tab(&db).await;
        let second_tab = db.create_tab(session_id, "Second", None).await.unwrap().id;
        let foreign = add_pane(&db, second_tab, "foreign").await;

        assert!(db.focus_pane(first_tab, foreign).await.unwrap().is_none());
        assert_eq!(
            db.get_tab(first_tab)
                .await
                .unwrap()
                .unwrap()
                .focused_pane_id,
            None
        );
    }

    #[tokio::test]
    async fn legacy_focus_write_does_not_bump_an_unchanged_revision() {
        let db = test_db().await;
        let (_session_id, tab_id) = seed_tab(&db).await;
        let pane = add_pane(&db, tab_id, "pane").await;

        let first = db.set_focused_pane(tab_id, Some(pane)).await.unwrap();
        let again = db.set_focused_pane(tab_id, Some(pane)).await.unwrap();
        assert!(first.is_some());
        assert_eq!(again, None);
    }
}
