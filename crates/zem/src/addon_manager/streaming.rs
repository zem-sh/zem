use anyhow::Result;
use tokio::sync::mpsc;

use crate::PaneOutputEvent;

use super::AddonManager;

impl AddonManager {
    pub async fn on_create(
        &self,
        pane_id: i32,
        _tab_id: i32,
        _project_id: i32,
        cwd: Option<&str>,
        extra: &str,
        pane: &str,
    ) -> Result<(String, Option<String>)> {
        let entry = self.entry_for_pane(pane)?;

        let client = &entry.client;
        let resp = client
            .send_request("on_create", serde_json::json!({
                "pane_id": pane_id,
                "pane": pane,
                "cwd": cwd.unwrap_or(""),
                "extra": extra,
            }))
            .await
            .map_err(|e| anyhow::anyhow!("on_create failed: {}", e))?;

        {
            let mut sessions = self.active_sessions.lock().await;
            sessions.entry(pane.to_string()).or_default().insert(pane_id);
        }

        let collection = resp.get("collection")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        let extra_str = resp.get("extra")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        Ok((extra_str, collection))
    }

    pub async fn on_destroy(&self, pane: &str, pane_id: i32, reason: &str) -> Result<()> {
        let entry = match self.entry_for_pane(pane) {
            Ok(e) => e,
            Err(e) => {
                tracing::warn!("on_destroy: {}: {}", pane_id, e);
                return Err(e);
            }
        };
        let client = &entry.client;
        if let Err(e) = client
            .send_request("on_destroy", serde_json::json!({
                "pane_id": pane_id,
                "pane": pane,
                "reason": reason,
            }))
            .await
        {
            tracing::warn!("on_destroy failed for pane {}: {}", pane_id, e);
            return Err(anyhow::anyhow!("on_destroy failed: {}", e));
        }
        self.stream_manager().unregister_all(pane_id).await;
        Ok(())
    }

    pub async fn on_resize(
        &self,
        pane: &str,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let client = &entry.client;
        client
            .send_request("on_resize", serde_json::json!({
                "pane_id": pane_id,
                "pane": pane,
                "cols": cols,
                "rows": rows,
                "width_px": width_px,
                "height_px": height_px,
            }))
            .await
            .map_err(|e| anyhow::anyhow!("on_resize failed: {}", e))?;
        Ok(())
    }

    pub async fn init_stream(
        &self,
        pane: &str,
        pane_id: i32,
    ) -> Result<(mpsc::Receiver<PaneOutputEvent>, u64)> {
        let entry = self.entry_for_pane(pane)?;
        let client = entry.client.clone();

        let rx = client.subscribe_output(pane_id).await
            .map_err(|e| anyhow::anyhow!("subscribe_output failed: {}", e))?;

        let (tx, output_rx) = mpsc::channel(256);
        let stream_id = self.stream_manager().register(pane_id, tx.clone()).await;

        let stream_mgr = self.stream_manager().clone();
        let client_resize = client.clone();
        let pane_clone = pane.to_string();
        tokio::spawn(async move {
            let mut rx = rx;
            while let Some(event) = rx.recv().await {
                let pane_event = if event.exited {
                    PaneOutputEvent::Exit(event.data)
                } else {
                    PaneOutputEvent::Data(event.data)
                };
                if tx.send(pane_event).await.is_err() {
                    break;
                }
            }
            if let Some(size) = stream_mgr.unregister(pane_id, stream_id).await {
                let _ = client_resize
                    .send_request("on_resize", serde_json::json!({
                        "pane_id": pane_id,
                        "pane": pane_clone,
                        "cols": size.cols,
                        "rows": size.rows,
                        "width_px": size.width_px,
                        "height_px": size.height_px,
                    }))
                    .await;
            }
        });

        Ok((output_rx, stream_id))
    }

    pub async fn write_input(&self, pane: &str, pane_id: i32, data: &[u8]) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let client = &entry.client;

        use base64::Engine;
        client
            .send_request("execute_command", serde_json::json!({
                "pane_id": pane_id,
                "pane": pane,
                "command": "input",
                "payload": base64::engine::general_purpose::STANDARD.encode(data),
            }))
            .await
            .map_err(|e| anyhow::anyhow!("write_input failed: {}", e))?;

        Ok(())
    }
}
