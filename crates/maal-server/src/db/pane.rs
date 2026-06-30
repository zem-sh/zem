use anyhow::Result;
use maal_common::Pane;

use super::{pane_from_row, Database};

impl Database {
    pub async fn upsert_pane(&self, pane: &Pane) -> Result<Pane> {
        let conn = self.db.connect()?;
        let extra_str = pane.extra.to_string();
        if pane.id == 0 {
            conn.execute(
                "INSERT INTO panes (tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, collection) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                (pane.tab_id, pane.kind.as_str(), pane.name.as_str(), pane.icon.as_deref(), pane.description.as_deref(), pane.cwd.as_deref(), pane.status.to_string().as_str(), pane.width, pane.height, pane.position as i32, pane.column_idx as i32, pane.row_idx as i32, extra_str.as_str(), pane.collection.as_deref()),
            ).await?;
            let id = conn.last_insert_rowid() as i32;
            Ok(self.get_pane(id).await?.unwrap())
        } else {
            conn.execute(
                "UPDATE panes SET tab_id = ?1, kind = ?2, name = ?3, icon = ?4, description = ?5, cwd = ?6, status = ?7, width = ?8, height = ?9, position = ?10, column_idx = ?11, row_idx = ?12, extra = ?13, collection = ?14 WHERE id = ?15",
                (pane.tab_id, pane.kind.as_str(), pane.name.as_str(), pane.icon.as_deref(), pane.description.as_deref(), pane.cwd.as_deref(), pane.status.to_string().as_str(), pane.width, pane.height, pane.position as i32, pane.column_idx as i32, pane.row_idx as i32, extra_str.as_str(), pane.collection.as_deref(), pane.id),
            ).await?;
            Ok(self.get_pane(pane.id).await?.unwrap())
        }
    }

    pub async fn get_pane(&self, id: i32) -> Result<Option<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, collection, created_at, updated_at FROM panes WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(pane_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_panes(&self, workspace_id: i32) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status, p.width, p.height, p.position, p.column_idx, p.row_idx, p.extra, p.collection, p.created_at, p.updated_at FROM panes p JOIN tabs t ON p.tab_id = t.id WHERE t.workspace_id = ?1 ORDER BY p.column_idx, p.row_idx", [workspace_id]).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn list_panes_by_tab(&self, tab_id: i32) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, collection, created_at, updated_at FROM panes WHERE tab_id = ?1 ORDER BY column_idx, row_idx", [tab_id]).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn list_panes_by_collection(&self, workspace_id: i32, collection: &str) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status, p.width, p.height, p.position, p.column_idx, p.row_idx, p.extra, p.collection, p.created_at, p.updated_at FROM panes p JOIN tabs t ON p.tab_id = t.id WHERE t.workspace_id = ?1 AND p.collection = ?2 ORDER BY p.column_idx, p.row_idx",
            (workspace_id, collection),
        ).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn set_pane_collection(&self, pane_id: i32, collection: Option<&str>) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "UPDATE panes SET collection = ?1 WHERE id = ?2",
            (collection, pane_id),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_pane(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        // Delete addon data for this pane first
        conn.execute("DELETE FROM addon_data WHERE pane_id = ?1", [id])
            .await?;
        conn.execute("DELETE FROM panes WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn delete_addon_data_for_pane(&self, pane_id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM addon_data WHERE pane_id = ?1", [pane_id])
            .await?;
        Ok(())
    }

    pub async fn append_addon_data(&self, addon_id: &str, pane_id: Option<i32>, kind: &str, data: &[u8]) -> Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO addon_data (addon_id, pane_id, kind, data) VALUES (?1, ?2, ?3, ?4)",
            (addon_id, pane_id, kind, data),
        )
        .await?;
        Ok(())
    }

    pub async fn get_pane_cwd(&self, pane_id: i32) -> Result<Option<String>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query("SELECT cwd FROM panes WHERE id = ?1", [pane_id])
            .await?;
        match rows.next().await? {
            Some(row) => Ok(row.get_value(0)?.as_text().cloned()),
            None => Ok(None),
        }
    }

    pub async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("UPDATE panes SET cwd = ?1 WHERE id = ?2", (cwd, pane_id))
            .await?;
        Ok(())
    }

    pub async fn set_pane_status(&self, pane_id: i32, status: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "UPDATE panes SET status = ?1 WHERE id = ?2",
            (status, pane_id),
        )
        .await?;
        Ok(())
    }
}
