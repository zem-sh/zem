use anyhow::Result;
use sqlx::Row;

use super::Database;
use crate::layout::tiling;
use crate::layout::HostPaneFlags;
use crate::types::Column;

impl Database {
    pub async fn get_layout_document(&self, tab_id: i32) -> Result<serde_json::Value> {
        let raw: Option<String> =
            sqlx::query_scalar("SELECT layout_document FROM tabs WHERE id = ?1")
                .bind(tab_id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(raw
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| serde_json::json!({})))
    }

    pub async fn save_layout_document(
        &self,
        tab_id: i32,
        document: &serde_json::Value,
        bump_revision: bool,
    ) -> Result<()> {
        let sql = if bump_revision {
            "UPDATE tabs SET layout_document = ?1, layout_revision = layout_revision + 1 WHERE id = ?2"
        } else {
            "UPDATE tabs SET layout_document = ?1 WHERE id = ?2"
        };
        sqlx::query(sql)
            .bind(document.to_string())
            .bind(tab_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_tab_layout_type(&self, tab_id: i32, layout_type: &str) -> Result<()> {
        sqlx::query("UPDATE tabs SET layout_type = ?1 WHERE id = ?2")
            .bind(layout_type)
            .bind(tab_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_layout_stash(&self, tab_id: i32) -> Result<serde_json::Value> {
        let raw: Option<String> = sqlx::query_scalar("SELECT layout_stash FROM tabs WHERE id = ?1")
            .bind(tab_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(raw
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| serde_json::json!({})))
    }

    pub async fn save_layout_stash(&self, tab_id: i32, stash: &serde_json::Value) -> Result<()> {
        sqlx::query("UPDATE tabs SET layout_stash = ?1 WHERE id = ?2")
            .bind(stash.to_string())
            .bind(tab_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_layout_state(
        &self,
        pane_id: i32,
        state: &serde_json::Value,
    ) -> Result<()> {
        sqlx::query("UPDATE panes SET layout_state = ?1 WHERE id = ?2")
            .bind(state.to_string())
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn insert_pane_row(&self, pane: &crate::Pane) -> Result<crate::Pane> {
        self.upsert_pane(pane).await
    }

    /// Convert the legacy column grid into per-tab layout documents, then drop
    /// the tiling-only tables and pane columns.
    pub async fn migrate_layout_documents(&self) -> Result<()> {
        let has_columns: i32 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'columns'",
        )
        .fetch_one(&self.pool)
        .await?;
        if has_columns == 0 {
            return Ok(());
        }

        let tabs: Vec<(i32, String)> = sqlx::query_as("SELECT id, layout_type FROM tabs")
            .fetch_all(&self.pool)
            .await?;

        for (tab_id, layout_type) in tabs {
            let columns = self.list_legacy_columns(tab_id).await.unwrap_or_default();
            let pane_rows = sqlx::query(
                "SELECT id, column_id, row_idx, height, layout_state FROM panes WHERE tab_id = ?1",
            )
            .bind(tab_id)
            .fetch_all(&self.pool)
            .await?;

            let mut panes = Vec::new();
            for row in pane_rows {
                let id: i32 = row.try_get(0)?;
                let column_id: Option<i32> = row.try_get(1)?;
                let row_idx: i32 = row.try_get(2)?;
                let height: Option<f64> = row.try_get(3)?;
                let state_raw: String = row.try_get(4)?;
                let state: serde_json::Value =
                    serde_json::from_str(&state_raw).unwrap_or_else(|_| serde_json::json!({}));
                let flags = HostPaneFlags {
                    minimized: state
                        .get("minimized")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                };
                sqlx::query("UPDATE panes SET layout_state = ?1 WHERE id = ?2")
                    .bind(flags.to_json().to_string())
                    .bind(id)
                    .execute(&self.pool)
                    .await?;
                panes.push((id, column_id, row_idx as u32, height, state));
            }

            let document = if layout_type == crate::layout::LAYOUT_TYPE_FLOATING {
                let ids: Vec<i32> = panes.iter().map(|p| p.0).collect();
                crate::layout::floating::init(&ids).unwrap_or_else(|_| serde_json::json!({}))
            } else {
                tiling::document_from_legacy(&columns, &panes)
            };
            sqlx::query("UPDATE tabs SET layout_document = ?1 WHERE id = ?2")
                .bind(document.to_string())
                .bind(tab_id)
                .execute(&self.pool)
                .await?;
        }

        self.rebuild_panes_without_tiling_columns().await?;
        sqlx::query("DROP TABLE IF EXISTS columns")
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    async fn list_legacy_columns(&self, tab_id: i32) -> Result<Vec<Column>> {
        let rows = sqlx::query(
            "SELECT id, tab_id, position, width, created_at, updated_at FROM columns WHERE tab_id = ?1 ORDER BY position",
        )
        .bind(tab_id)
        .fetch_all(&self.pool)
        .await?;
        let mut columns = Vec::new();
        for row in rows {
            columns.push(super::column::column_from_row(&row)?);
        }
        Ok(columns)
    }

    async fn rebuild_panes_without_tiling_columns(&self) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DROP TABLE IF EXISTS pane_collections_backup")
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "CREATE TABLE pane_collections_backup (pane_id INTEGER NOT NULL, collection_id TEXT NOT NULL)",
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "INSERT INTO pane_collections_backup (pane_id, collection_id) SELECT pane_id, collection_id FROM pane_collections",
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "CREATE TABLE panes_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
                kind TEXT NOT NULL DEFAULT 'terminal',
                name TEXT NOT NULL DEFAULT '',
                icon TEXT,
                description TEXT,
                cwd TEXT,
                status TEXT NOT NULL DEFAULT 'idle'
                    CHECK (status IN ('idle', 'running', 'working', 'blocked', 'done', 'error', 'success')),
                extra TEXT NOT NULL DEFAULT '{}',
                collection TEXT,
                pinned BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                temp_name TEXT,
                temp_icon TEXT,
                layout_state TEXT NOT NULL DEFAULT '{}'
            )",
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO panes_new (id, tab_id, kind, name, icon, description, cwd, status, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state) SELECT id, tab_id, kind, name, icon, description, cwd, status, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state FROM panes",
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query("DROP TABLE panes").execute(&mut *tx).await?;
        sqlx::query("ALTER TABLE panes_new RENAME TO panes")
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "CREATE TRIGGER IF NOT EXISTS panes_updated_at
             AFTER UPDATE ON panes FOR EACH ROW
             BEGIN
                 UPDATE panes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
             END",
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM pane_collections")
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO pane_collections (pane_id, collection_id) SELECT pane_id, collection_id FROM pane_collections_backup",
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query("DROP TABLE pane_collections_backup")
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::db::Database;
    use crate::layout::host;
    use crate::layout::EngineCommand;
    use crate::types::{Session, UserRole};
    use serde_json::json;

    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_layout_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    async fn seed_tab(db: &Database) -> i32 {
        let user = db.add_user("layout-test", UserRole::User).await.unwrap();
        let _ = user;
        let mut session = Session::new("P".to_string());
        let session = db.upsert_session(&mut session).await.unwrap();
        db.create_tab(session.id, "Tab", None).await.unwrap().id
    }

    async fn add_pane(db: &Database, tab_id: i32, name: &str) -> i32 {
        let mut pane = crate::Pane::new(tab_id, "terminal".into(), name.into());
        pane = db.upsert_pane(&pane).await.unwrap();
        let loaded = host::load(db, tab_id, None).await.unwrap();
        let document = crate::layout::tiling::place(&loaded.document, pane.id, &json!({})).unwrap();
        db.save_layout_document(tab_id, &document, true)
            .await
            .unwrap();
        pane.id
    }

    #[tokio::test]
    async fn migrations_apply_on_fresh_db() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let loaded = host::load(&db, tab_id, None).await.unwrap();
        assert!(loaded.panes.is_empty());
    }

    #[tokio::test]
    async fn save_and_reload_layout_roundtrip() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let pa = add_pane(&db, tab_id, "a").await;
        let pb = {
            let mut pane = crate::Pane::new(tab_id, "terminal".into(), "b".into());
            pane = db.upsert_pane(&pane).await.unwrap();
            let loaded = host::load(&db, tab_id, None).await.unwrap();
            let document = crate::layout::tiling::apply(
                &loaded.document,
                &loaded.flags,
                &EngineCommand {
                    op: "split".into(),
                    payload: json!({ "pane_id": pa, "new_pane_id": pane.id }),
                },
            )
            .unwrap();
            db.save_layout_document(tab_id, &document, true)
                .await
                .unwrap();
            pane.id
        };

        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let presentation = crate::layout::tiling::present(&loaded.document, &loaded.flags).unwrap();
        assert_eq!(presentation.order, vec![pa, pb]);

        let document = crate::layout::tiling::apply(
            &loaded.document,
            &loaded.flags,
            &EngineCommand {
                op: "move".into(),
                payload: json!({ "pane_id": pa, "direction": "right" }),
            },
        )
        .unwrap();
        db.save_layout_document(tab_id, &document, true)
            .await
            .unwrap();
        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let cols = loaded.document["columns"].as_array().unwrap();
        assert_eq!(cols.len(), 2);
    }

    #[tokio::test]
    async fn every_save_bumps_the_tab_revision() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let start = db.get_tab(tab_id).await.unwrap().unwrap().layout_revision;
        add_pane(&db, tab_id, "a").await;
        assert!(db.get_tab(tab_id).await.unwrap().unwrap().layout_revision > start);
    }

    async fn switch_engine(db: &Database, tab_id: i32, layout_type: &str) {
        let mut loaded = host::load(db, tab_id, None).await.unwrap();
        let document = host::document_for_engine_switch(db, None, &loaded, layout_type)
            .await
            .unwrap();
        db.set_tab_layout_type(tab_id, layout_type).await.unwrap();
        loaded.tab.layout_type = layout_type.to_string();
        db.save_layout_document(tab_id, &document, true)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn switching_engines_restores_the_previous_tiling_columns() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let pa = add_pane(&db, tab_id, "a").await;
        let pb = {
            let mut pane = crate::Pane::new(tab_id, "terminal".into(), "b".into());
            pane = db.upsert_pane(&pane).await.unwrap();
            let loaded = host::load(&db, tab_id, None).await.unwrap();
            let document = crate::layout::tiling::apply(
                &loaded.document,
                &loaded.flags,
                &EngineCommand {
                    op: "split".into(),
                    payload: json!({ "pane_id": pa, "new_pane_id": pane.id }),
                },
            )
            .unwrap();
            db.save_layout_document(tab_id, &document, true)
                .await
                .unwrap();
            pane.id
        };

        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let cols = loaded.document["columns"].as_array().unwrap();
        assert_eq!(cols.len(), 1);
        assert_eq!(cols[0]["panes"].as_array().unwrap().len(), 2);

        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_FLOATING).await;
        let loaded = host::load(&db, tab_id, None).await.unwrap();
        assert_eq!(loaded.tab.layout_type, "floating");
        assert_eq!(loaded.document["windows"].as_array().unwrap().len(), 2);

        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_TILING).await;
        let loaded = host::load(&db, tab_id, None).await.unwrap();
        assert_eq!(loaded.tab.layout_type, "tiling");
        let cols = loaded.document["columns"].as_array().unwrap();
        assert_eq!(cols.len(), 1);
        let panes = cols[0]["panes"].as_array().unwrap();
        assert_eq!(panes.len(), 2);
        assert_eq!(panes[0]["id"], pa);
        assert_eq!(panes[1]["id"], pb);
    }

    #[tokio::test]
    async fn switching_engines_restores_floating_window_rects() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let pa = add_pane(&db, tab_id, "a").await;
        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_FLOATING).await;

        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let document = crate::layout::floating::apply(
            &loaded.document,
            &loaded.flags,
            &EngineCommand {
                op: "set_rect".into(),
                payload: json!({
                    "pane_id": pa,
                    "rect": { "x": 0.2, "y": 0.3, "w": 0.4, "h": 0.35, "z": 1 }
                }),
            },
        )
        .unwrap();
        db.save_layout_document(tab_id, &document, true)
            .await
            .unwrap();

        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_TILING).await;
        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_FLOATING).await;

        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let window = &loaded.document["windows"].as_array().unwrap()[0];
        assert_eq!(window["id"], pa);
        assert_eq!(window["x"], 0.2);
        assert_eq!(window["y"], 0.3);
        assert_eq!(window["w"], 0.4);
        assert_eq!(window["h"], 0.35);
    }

    #[tokio::test]
    async fn restored_layout_places_panes_added_on_another_engine() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let pa = add_pane(&db, tab_id, "a").await;
        let pb = {
            let mut pane = crate::Pane::new(tab_id, "terminal".into(), "b".into());
            pane = db.upsert_pane(&pane).await.unwrap();
            let loaded = host::load(&db, tab_id, None).await.unwrap();
            let document = crate::layout::tiling::apply(
                &loaded.document,
                &loaded.flags,
                &EngineCommand {
                    op: "split".into(),
                    payload: json!({ "pane_id": pa, "new_pane_id": pane.id }),
                },
            )
            .unwrap();
            db.save_layout_document(tab_id, &document, true)
                .await
                .unwrap();
            pane.id
        };

        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_FLOATING).await;
        let pc = add_pane_without_placing(&db, tab_id, "c").await;
        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let document = crate::layout::floating::place(&loaded.document, pc, &json!({})).unwrap();
        db.save_layout_document(tab_id, &document, true)
            .await
            .unwrap();

        switch_engine(&db, tab_id, crate::layout::LAYOUT_TYPE_TILING).await;
        let loaded = host::load(&db, tab_id, None).await.unwrap();
        let cols = loaded.document["columns"].as_array().unwrap();
        assert_eq!(cols[0]["panes"].as_array().unwrap().len(), 2);
        assert_eq!(cols[0]["panes"][0]["id"], pa);
        assert_eq!(cols[0]["panes"][1]["id"], pb);
        let presentation = crate::layout::tiling::present(&loaded.document, &loaded.flags).unwrap();
        assert!(presentation.order.contains(&pc));
        let placed: Vec<i32> = cols
            .iter()
            .flat_map(|col| col["panes"].as_array().unwrap().iter())
            .map(|pane| pane["id"].as_i64().unwrap() as i32)
            .collect();
        assert!(placed.contains(&pc));
    }

    async fn add_pane_without_placing(db: &Database, tab_id: i32, name: &str) -> i32 {
        let pane = crate::Pane::new(tab_id, "terminal".into(), name.into());
        db.upsert_pane(&pane).await.unwrap().id
    }
}
