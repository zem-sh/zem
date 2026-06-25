use anyhow::Result;
use maal_common::Pane;

use super::{pane_from_row, Database};

impl Database {
    pub async fn upsert_pane(&self, pane: &Pane) -> Result<Pane> {
        let conn = self.db.connect()?;
        let extra_str = pane.extra.to_string();
        if pane.id == 0 {
            conn.execute(
                "INSERT INTO panes (tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                (pane.tab_id, pane.kind.as_str(), pane.name.as_str(), pane.icon.as_deref(), pane.description.as_deref(), pane.cwd.as_deref(), pane.status.to_string().as_str(), pane.width, pane.height, pane.position as i32, pane.column_idx as i32, pane.row_idx as i32, extra_str.as_str()),
            ).await?;
            let id = conn.last_insert_rowid() as i32;
            Ok(self.get_pane(id).await?.unwrap())
        } else {
            conn.execute(
                "UPDATE panes SET tab_id = ?1, kind = ?2, name = ?3, icon = ?4, description = ?5, cwd = ?6, status = ?7, width = ?8, height = ?9, position = ?10, column_idx = ?11, row_idx = ?12, extra = ?13 WHERE id = ?14",
                (pane.tab_id, pane.kind.as_str(), pane.name.as_str(), pane.icon.as_deref(), pane.description.as_deref(), pane.cwd.as_deref(), pane.status.to_string().as_str(), pane.width, pane.height, pane.position as i32, pane.column_idx as i32, pane.row_idx as i32, extra_str.as_str(), pane.id),
            ).await?;
            Ok(self.get_pane(pane.id).await?.unwrap())
        }
    }

    pub async fn get_pane(&self, id: i32) -> Result<Option<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, created_at, updated_at FROM panes WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(pane_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_panes(&self, workspace_id: i32) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status, p.width, p.height, p.position, p.column_idx, p.row_idx, p.extra, p.created_at, p.updated_at FROM panes p JOIN tabs t ON p.tab_id = t.id WHERE t.workspace_id = ?1 ORDER BY p.column_idx, p.row_idx", [workspace_id]).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn list_panes_by_tab(&self, tab_id: i32) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, created_at, updated_at FROM panes WHERE tab_id = ?1 ORDER BY column_idx, row_idx", [tab_id]).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn delete_pane(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM panes WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn append_pane_data(&self, pane_id: i32, kind: &str, data: &[u8]) -> Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO pane_data (pane_id, kind, data) VALUES (?1, ?2, ?3)",
            (pane_id, kind, data),
        )
        .await?;
        Ok(())
    }

    pub async fn load_pane_data(&self, pane_id: i32, kind: &str) -> Result<Option<Vec<u8>>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query(
                "SELECT data FROM pane_data WHERE pane_id = ?1 AND kind = ?2 ORDER BY seq",
                (pane_id, kind),
            )
            .await?;
        let mut chunks: Vec<Vec<u8>> = Vec::new();
        while let Some(row) = rows.next().await? {
            let data = row.get_value(0)?.as_blob().cloned().unwrap_or_default();
            chunks.push(data);
        }
        if chunks.is_empty() {
            return Ok(None);
        }
        let total_len: usize = chunks.iter().map(|c| c.len()).sum();
        let mut result = Vec::with_capacity(total_len);
        for chunk in chunks {
            result.extend_from_slice(&chunk);
        }
        Ok(Some(result))
    }

    pub async fn clear_pane_data(&self, pane_id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM pane_data WHERE pane_id = ?1", (pane_id,))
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

    pub async fn set_pane_extra_field(&self, pane_id: i32, key: &str, value: &str) -> Result<()> {
        let conn = self.db.connect()?;
        let extra_str = {
            let mut rows = conn
                .query("SELECT extra FROM panes WHERE id = ?1", [pane_id])
                .await?;
            match rows.next().await? {
                Some(row) => row
                    .get_value(0)?
                    .as_text()
                    .cloned()
                    .unwrap_or_else(|| "{}".to_string()),
                None => "{}".to_string(),
            }
        };
        let mut extra: serde_json::Value =
            serde_json::from_str(&extra_str).unwrap_or(serde_json::json!({}));
        if let Some(obj) = extra.as_object_mut() {
            obj.insert(
                key.to_string(),
                serde_json::Value::String(value.to_string()),
            );
        }
        let new_extra = serde_json::to_string(&extra)?;
        conn.execute(
            "UPDATE panes SET extra = ?1 WHERE id = ?2",
            (new_extra.as_str(), pane_id),
        )
        .await?;
        Ok(())
    }
}
