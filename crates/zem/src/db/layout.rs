use std::collections::HashMap;

use anyhow::Result;
use sqlx::Row;

use super::column::column_from_row;
use super::Database;
use crate::layout::{LayoutDiff, TabLayout};
use crate::types::Column;

impl Database {
    /// Load a tab's full layout (columns in position order + panes).
    pub async fn load_tab_layout(&self, tab_id: i32) -> Result<TabLayout> {
        let columns = self.list_columns(tab_id).await?;
        let panes = self.list_panes_by_tab(tab_id).await?;
        let mut layout = TabLayout {
            tab_id,
            columns,
            panes,
            ..TabLayout::new(tab_id)
        };
        // A minimized pane is out of the grid; rows written before that was so
        // are brought in line here instead of holding space for a hidden pane.
        crate::layout::tiling::normalize(&mut layout);
        Ok(layout)
    }

    /// Persist a layout mutation in a single transaction.
    ///
    /// New columns/panes carry negative temporary ids; real ids are assigned
    /// here and the in-memory `layout` is fixed up so callers can build an
    /// accurate snapshot afterwards. Returns the temp→real pane id map.
    pub async fn save_tab_layout(
        &self,
        layout: &mut TabLayout,
        diff: &LayoutDiff,
    ) -> Result<HashMap<i32, i32>> {
        let mut tx = self.pool.begin().await?;

        // 1. Insert new columns (temp id → real id).
        let mut col_map: HashMap<i32, Column> = HashMap::new();
        for col in &diff.columns_to_insert {
            let row = sqlx::query(
                "INSERT INTO columns (tab_id, position, width) VALUES (?1, ?2, ?3) RETURNING id, tab_id, position, width, created_at, updated_at",
            )
            .bind(col.tab_id)
            .bind(col.position as i32)
            .bind(col.width)
            .fetch_one(&mut *tx)
            .await?;
            col_map.insert(col.id, column_from_row(&row)?);
        }

        // 2. Update changed columns.
        for id in &diff.column_ids_to_update {
            if let Some(col) = layout.columns.iter().find(|c| c.id == *id) {
                sqlx::query("UPDATE columns SET position = ?1, width = ?2 WHERE id = ?3")
                    .bind(col.position as i32)
                    .bind(col.width)
                    .bind(col.id)
                    .execute(&mut *tx)
                    .await?;
            }
        }

        // 3. Insert new panes (remap temp column ids to real ones).
        let mut pane_map: HashMap<i32, i32> = HashMap::new();
        for pane in &diff.panes_to_insert {
            let column_id = pane
                .column_id
                .map(|cid| col_map.get(&cid).map(|c| c.id).unwrap_or(cid));
            let extra_str = pane.extra.to_string();
            let layout_state_str = pane.layout_state.to_string();
            let row = sqlx::query(
                "INSERT INTO panes (tab_id, kind, name, icon, description, cwd, status, width, height, position, column_id, row_idx, extra, collection, pinned, temp_name, temp_icon, layout_state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18) RETURNING id",
            )
            .bind(pane.tab_id)
            .bind(pane.kind.as_str())
            .bind(pane.name.as_str())
            .bind(pane.icon.as_deref())
            .bind(pane.description.as_deref())
            .bind(pane.cwd.as_deref())
            .bind(pane.status.to_string().as_str())
            .bind(pane.width)
            .bind(pane.height)
            .bind(pane.position as i32)
            .bind(column_id)
            .bind(pane.row_idx as i32)
            .bind(extra_str.as_str())
            .bind(pane.collection.as_deref())
            .bind(pane.pinned)
            .bind(pane.temp_name.as_deref())
            .bind(pane.temp_icon.as_deref())
            .bind(layout_state_str.as_str())
            .fetch_one(&mut *tx)
            .await?;
            let real_id: i32 = row.try_get(0)?;
            pane_map.insert(pane.id, real_id);
        }

        // 4. Update layout fields on changed panes. A pane may have moved into
        //    a freshly-inserted column, so remap temp column ids like in step 3.
        //    This must run before columns are deleted so the `ON DELETE
        //    CASCADE` on panes.column_id never removes a pane that simply left
        //    a column.
        for id in &diff.pane_ids_to_update {
            if let Some(pane) = layout.panes.iter().find(|p| p.id == *id) {
                let column_id = pane
                    .column_id
                    .map(|cid| col_map.get(&cid).map(|c| c.id).unwrap_or(cid));
                let layout_state_str = pane.layout_state.to_string();
                sqlx::query(
                    "UPDATE panes SET column_id = ?1, row_idx = ?2, height = ?3, width = ?4, position = ?5, layout_state = ?6 WHERE id = ?7",
                )
                .bind(column_id)
                .bind(pane.row_idx as i32)
                .bind(pane.height)
                .bind(pane.width)
                .bind(pane.position as i32)
                .bind(layout_state_str.as_str())
                .bind(pane.id)
                .execute(&mut *tx)
                .await?;
            }
        }

        // 5. Delete removed panes.
        for id in &diff.pane_ids_to_delete {
            sqlx::query("DELETE FROM panes WHERE id = ?1")
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }

        // 6. Delete removed columns (any remaining panes cascade away).
        for id in &diff.column_ids_to_delete {
            sqlx::query("DELETE FROM columns WHERE id = ?1")
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }

        // 7. Enforce the "no empty columns" invariant.
        sqlx::query(
            "DELETE FROM columns WHERE tab_id = ?1 AND NOT EXISTS (SELECT 1 FROM panes WHERE panes.column_id = columns.id)",
        )
        .bind(layout.tab_id)
        .execute(&mut *tx)
        .await?;

        // 8. Bump the tab's layout revision in the same transaction, so a
        //    snapshot can never claim a revision older than the state it
        //    describes.
        sqlx::query("UPDATE tabs SET layout_revision = layout_revision + 1 WHERE id = ?1")
            .bind(layout.tab_id)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;

        // 9. Fix up in-memory ids so the caller can snapshot the result.
        for col in layout.columns.iter_mut() {
            if let Some(real) = col_map.get(&col.id) {
                col.id = real.id;
                col.created_at = real.created_at.clone();
                col.updated_at = real.updated_at.clone();
            }
        }
        for pane in layout.panes.iter_mut() {
            if let Some(real) = pane_map.get(&pane.id) {
                pane.id = *real;
            }
            if let Some(cid) = pane.column_id {
                if let Some(real) = col_map.get(&cid) {
                    pane.column_id = Some(real.id);
                }
            }
        }

        // 10. Mirror step 7: the SQL cleanup above can drop columns that were
        //     empty in memory too, and a snapshot must not advertise a column
        //     the database no longer has.
        let occupied: std::collections::HashSet<i32> =
            layout.panes.iter().filter_map(|p| p.column_id).collect();
        layout.columns.retain(|c| occupied.contains(&c.id));

        Ok(pane_map)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use crate::layout::tiling;
    use crate::layout::MoveDirection;
    use crate::types::{Session, UserRole};

    /// Unique temp DB per call so parallel tests don't share a file.
    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_layout_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    /// Seed a user → session → tab and return the tab id.
    async fn seed_tab(db: &Database) -> i32 {
        let user = db.add_user("layout-test", UserRole::User).await.unwrap();
        let mut session = Session::new("P".to_string());
        let session = db.upsert_session(&mut session).await.unwrap();
        db.create_tab(session.id, "Tab", None).await.unwrap().id
    }

    #[tokio::test]
    async fn migrations_apply_on_fresh_db() {
        let db = test_db().await; // runs every migration incl. the layout one
        let tab_id = seed_tab(&db).await;
        let layout = db.load_tab_layout(tab_id).await.unwrap();
        assert!(layout.columns.is_empty());
        assert!(layout.panes.is_empty());
    }

    #[tokio::test]
    async fn save_and_reload_layout_roundtrip() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;

        // Create pane A in a new rightmost column.
        let mut layout = TabLayout::new(tab_id);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();
        assert!(pa > 0);

        // Split → pane B joins A's column.
        let (diff, tb) = tiling::split(&mut layout, pa, "terminal", "b", serde_json::json!({}))
            .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pb = *map.get(&tb).unwrap();

        let reloaded = db.load_tab_layout(tab_id).await.unwrap();
        assert_eq!(reloaded.columns.len(), 1);
        assert_eq!(reloaded.panes.len(), 2);
        let col_id = reloaded.columns[0].id;
        assert!(reloaded.panes.iter().all(|p| p.column_id == Some(col_id)));

        // Move A right → A splits out into a new column (2 columns).
        let mut layout = db.load_tab_layout(tab_id).await.unwrap();
        let diff = tiling::move_pane(&mut layout, pa, MoveDirection::Right).unwrap();
        assert!(diff.pane_ids_to_update.contains(&pa));
        db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let reloaded = db.load_tab_layout(tab_id).await.unwrap();
        assert_eq!(reloaded.columns.len(), 2);
        let col_a = reloaded.panes.iter().find(|p| p.id == pa).unwrap().column_id.unwrap();
        assert_eq!(reloaded.columns.iter().find(|c| c.id == col_a).unwrap().position, 1);

        // Move B right → B joins A's column; B's old column collapses.
        let mut layout = db.load_tab_layout(tab_id).await.unwrap();
        let diff = tiling::move_pane(&mut layout, pb, MoveDirection::Right).unwrap();
        db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let reloaded = db.load_tab_layout(tab_id).await.unwrap();
        assert_eq!(reloaded.columns.len(), 1);
        assert_eq!(reloaded.panes.len(), 2);
        let mut rows: Vec<u32> = reloaded.panes.iter().map(|p| p.row_idx).collect();
        rows.sort();
        assert_eq!(rows, vec![0, 1]);
    }

    #[tokio::test]
    async fn close_collapses_column_in_db() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;

        let mut layout = TabLayout::new(tab_id);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        let mut layout = db.load_tab_layout(tab_id).await.unwrap();
        let diff = tiling::close(&mut layout, pa).unwrap();
        db.save_tab_layout(&mut layout, &diff).await.unwrap();

        let reloaded = db.load_tab_layout(tab_id).await.unwrap();
        assert!(reloaded.columns.is_empty());
        assert!(reloaded.panes.is_empty());
    }

    /// Every layout write moves the tab's revision forward, so a snapshot can
    /// never claim a revision older than the state it describes.
    #[tokio::test]
    async fn every_save_bumps_the_tab_revision() {
        async fn revision_of(db: &Database, tab_id: i32) -> i64 {
            db.get_tab(tab_id).await.unwrap().unwrap().layout_revision
        }

        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let start = revision_of(&db, tab_id).await;

        let mut layout = TabLayout::new(tab_id);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();
        let after_create = revision_of(&db, tab_id).await;
        assert!(after_create > start);

        let (diff, _) = tiling::split(&mut layout, pa, "terminal", "b", serde_json::json!({}))
            .unwrap();
        db.save_tab_layout(&mut layout, &diff).await.unwrap();
        assert!(revision_of(&db, tab_id).await > after_create);
    }

    /// The SQL cleanup of empty columns is mirrored in memory, so the snapshot
    /// built from the saved layout never advertises a column the database
    /// dropped.
    #[tokio::test]
    async fn save_leaves_no_empty_column_in_memory() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;

        let mut layout = TabLayout::new(tab_id);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        // Hand-built close: the engine drops the column, but a diff that
        // leaves it behind must still not survive the save.
        let mut layout = db.load_tab_layout(tab_id).await.unwrap();
        let mut diff = LayoutDiff::default();
        diff.pane_ids_to_delete.push(pa);
        layout.panes.retain(|p| p.id != pa);
        db.save_tab_layout(&mut layout, &diff).await.unwrap();

        assert!(layout.columns.is_empty());
        assert!(db.load_tab_layout(tab_id).await.unwrap().columns.is_empty());
    }

    /// Moving a pane between tabs changes both layouts, so both revisions move.
    #[tokio::test]
    async fn move_pane_to_tab_bumps_both_revisions() {        let db = test_db().await;
        let (tab_a, tab_b) = seed_two_tabs(&db).await;

        let mut layout = TabLayout::new(tab_a);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        let before_a = db.get_tab(tab_a).await.unwrap().unwrap().layout_revision;
        let before_b = db.get_tab(tab_b).await.unwrap().unwrap().layout_revision;

        db.move_pane_to_tab(pa, tab_b).await.unwrap();

        assert!(db.get_tab(tab_a).await.unwrap().unwrap().layout_revision > before_a);
        assert!(db.get_tab(tab_b).await.unwrap().unwrap().layout_revision > before_b);
    }

    /// Seed a session with two tabs and return both tab ids.
    async fn seed_two_tabs(db: &Database) -> (i32, i32) {
        let user = db.add_user("layout-test", UserRole::User).await.unwrap();
        let mut session = Session::new("P".to_string());
        let session = db.upsert_session(&mut session).await.unwrap();
        let a = db.create_tab(session.id, "A", None).await.unwrap().id;
        let b = db.create_tab(session.id, "B", None).await.unwrap().id;
        (a, b)
    }

    #[tokio::test]
    async fn move_pane_to_tab_moves_pane_and_compacts_source() {
        let db = test_db().await;
        let (tab_a, tab_b) = seed_two_tabs(&db).await;

        // Pane A + B stacked in tab A's single column.
        let mut layout = TabLayout::new(tab_a);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();
        let (diff, tb) =
            tiling::split(&mut layout, pa, "terminal", "b", serde_json::json!({}))
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pb = *map.get(&tb).unwrap();

        // Move the top pane (row 0) to tab B.
        let (src, dst) = db.move_pane_to_tab(pa, tab_b).await.unwrap();
        assert_eq!(src, tab_a);
        assert_eq!(dst, tab_b);

        // Source keeps the remaining pane, compacted to row 0.
        let layout_a = db.load_tab_layout(tab_a).await.unwrap();
        assert_eq!(layout_a.panes.len(), 1);
        assert_eq!(layout_a.panes[0].id, pb);
        assert_eq!(layout_a.panes[0].row_idx, 0);
        assert_eq!(layout_a.columns.len(), 1);

        // Target has the moved pane in its own column.
        let layout_b = db.load_tab_layout(tab_b).await.unwrap();
        assert_eq!(layout_b.panes.len(), 1);
        assert_eq!(layout_b.panes[0].id, pa);
        assert!(layout_b.panes[0].column_id.is_some());
        assert_eq!(layout_b.panes[0].row_idx, 0);
        assert_eq!(layout_b.columns.len(), 1);
    }

    #[tokio::test]
    async fn move_last_pane_leaves_source_tab_empty() {
        let db = test_db().await;
        let (tab_a, tab_b) = seed_two_tabs(&db).await;

        let mut layout = TabLayout::new(tab_a);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        db.move_pane_to_tab(pa, tab_b).await.unwrap();

        let layout_a = db.load_tab_layout(tab_a).await.unwrap();
        assert!(layout_a.panes.is_empty());
        assert!(layout_a.columns.is_empty());

        let layout_b = db.load_tab_layout(tab_b).await.unwrap();
        assert_eq!(layout_b.panes.len(), 1);
        assert_eq!(layout_b.panes[0].id, pa);
    }

    #[tokio::test]
    async fn new_pane_after_places_column_beside_source() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;

        let mut layout = TabLayout::new(tab_id);
        // A → column 0.
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        // B → appended at the far right (column 1).
        let (diff, tb) =
            tiling::new_pane(&mut layout, "terminal", "b", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pb = *map.get(&tb).unwrap();

        // C → inserted right after A's column; B must shift one step right and
        // be persisted as updated.
        let (diff, tc) = tiling::new_pane(
            &mut layout,
            "terminal",
            "c",
            None,
            serde_json::json!({}),
            Some(pa),
        )
        .unwrap();
        assert!(!diff.column_ids_to_update.is_empty());
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pc = *map.get(&tc).unwrap();

        let reloaded = db.load_tab_layout(tab_id).await.unwrap();
        let pos_of = |pane_id: i32| -> u32 {
            let col_id = reloaded
                .panes
                .iter()
                .find(|p| p.id == pane_id)
                .unwrap()
                .column_id
                .unwrap();
            reloaded
                .columns
                .iter()
                .find(|c| c.id == col_id)
                .unwrap()
                .position
        };
        assert_eq!(reloaded.columns.len(), 3);
        assert_eq!(pos_of(pa), 0);
        assert_eq!(pos_of(pc), 1);
        assert_eq!(pos_of(pb), 2);
    }

    #[tokio::test]
    async fn new_pane_after_unknown_pane_errors() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;
        let mut layout = TabLayout::new(tab_id);
        assert!(tiling::new_pane(
            &mut layout,
            "terminal",
            "a",
            None,
            serde_json::json!({}),
            Some(999),
        )
        .is_err());
    }

    /// Per-pane layout state (minimize, floating) survives a save and reload.
    #[tokio::test]
    async fn pane_layout_state_roundtrips() {
        let db = test_db().await;
        let tab_id = seed_tab(&db).await;

        let mut layout = TabLayout::new(tab_id);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        // Float it and minimize it in one mutation.
        let mut layout = db.load_tab_layout(tab_id).await.unwrap();
        let diff = tiling::apply_pane_state(&mut layout, pa, Some(true), Some(true), None).unwrap();
        db.save_tab_layout(&mut layout, &diff).await.unwrap();

        let reloaded = db.load_tab_layout(tab_id).await.unwrap();
        let pane = reloaded.panes.iter().find(|p| p.id == pa).unwrap();
        assert!(pane.column_id.is_none());
        let state = crate::layout::PaneLayoutState::read(&pane.layout_state);
        assert!(state.minimized);
        assert!(state.float.is_some());
        // The column it left is gone.
        assert!(reloaded.columns.is_empty());
    }

    /// A floating pane moved to another tab arrives docked there.
    #[tokio::test]
    async fn moving_a_floating_pane_to_another_tab_docks_it() {
        let db = test_db().await;
        let (tab_a, tab_b) = seed_two_tabs(&db).await;

        let mut layout = TabLayout::new(tab_a);
        let (diff, ta) =
            tiling::new_pane(&mut layout, "terminal", "a", None, serde_json::json!({}), None)
                .unwrap();
        let map = db.save_tab_layout(&mut layout, &diff).await.unwrap();
        let pa = *map.get(&ta).unwrap();

        let mut layout = db.load_tab_layout(tab_a).await.unwrap();
        let diff = tiling::float_pane(&mut layout, pa, None).unwrap();
        db.save_tab_layout(&mut layout, &diff).await.unwrap();

        db.move_pane_to_tab(pa, tab_b).await.unwrap();

        let layout_b = db.load_tab_layout(tab_b).await.unwrap();
        let pane = layout_b.panes.iter().find(|p| p.id == pa).unwrap();
        assert!(pane.column_id.is_some());
        let state = crate::layout::PaneLayoutState::read(&pane.layout_state);
        assert!(state.float.is_none());
        assert!(state.dock.is_none());
    }
}
