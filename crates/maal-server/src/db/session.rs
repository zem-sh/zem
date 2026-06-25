use anyhow::Result;

use crate::util::row::{row_int, row_optional_int, row_text};

use super::Database;

impl Database {
    pub async fn save_session(
        &self,
        data: &str,
        focused_ws: i32,
        focused_pane_id: Option<i32>,
        focused_tab_id: Option<i32>,
    ) -> Result<()> {
        let json_data: serde_json::Value =
            serde_json::from_str(data).unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
        let data_str = serde_json::to_string(&json_data)?;
        let conn = self.db.connect()?;
        let exists = {
            let mut rows = conn
                .query("SELECT 1 FROM sessions WHERE id = 1", ())
                .await?;
            rows.next().await?.is_some()
        };
        if exists {
            conn.execute(
                "UPDATE sessions SET data = ?1, focused_ws = ?2, focused_pane_id = ?3, focused_tab_id = ?4 WHERE id = 1",
                (data_str.as_str(), focused_ws, focused_pane_id, focused_tab_id),
            )
            .await?;
        } else {
            conn.execute("INSERT INTO sessions (id, data, focused_ws, focused_pane_id, focused_tab_id) VALUES (1, ?1, ?2, ?3, ?4)", (data_str.as_str(), focused_ws, focused_pane_id, focused_tab_id)).await?;
        }
        Ok(())
    }

    pub async fn load_session(&self) -> Result<Option<(String, i32, Option<i32>, Option<i32>)>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query(
                "SELECT data, focused_ws, focused_pane_id, focused_tab_id FROM sessions WHERE id = 1",
                (),
            )
            .await?;
        match rows.next().await? {
            Some(row) => {
                let data = row_text(&row, 0)?;
                let focused_ws = row_int(&row, 1)?;
                let focused_pane_id = row_optional_int(&row, 2)?;
                let focused_tab_id = row_optional_int(&row, 3)?;
                Ok(Some((data, focused_ws, focused_pane_id, focused_tab_id)))
            }
            None => Ok(None),
        }
    }
}
