use anyhow::Result;
use tokio::sync::broadcast;

use zem_common::proto_addon_lifecycle::{
    AttachEvent, CommandRequest,
    CreateEvent, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};
use zem_common::PaneOutputEvent;

use super::AddonManager;

impl AddonManager {
    pub async fn on_create(
        &self,
        pane_id: i32,
        tab_id: i32,
        workspace_id: i32,
        cwd: Option<&str>,
        extra: &str,
        pane: &str,
    ) -> Result<(String, Option<String>)> {
        let entry = self.entry_for_pane(pane)?;

        let mut client = entry.client.clone();
        let resp = client
            .on_create(CreateEvent {
                pane_id,
                tab_id,
                workspace_id,
                cwd: cwd.unwrap_or("").to_string(),
                extra: extra.to_string(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_create failed: {}", e))?;

        {
            let mut sessions = self.active_sessions.lock().await;
            sessions.entry(pane.to_string()).or_default().insert(pane_id);
        }

        let inner = resp.into_inner();
        let collection = if inner.collection.is_empty() {
            None
        } else {
            Some(inner.collection)
        };
        Ok((inner.extra, collection))
    }

    pub async fn on_attach(
        &self,
        pane_id: i32,
        tab_id: i32,
        workspace_id: i32,
        extra: &str,
        pane: &str,
    ) -> Result<String> {
        let entry = self.entry_for_pane(pane)?;

        let mut client = entry.client.clone();
        let resp = client
            .on_attach(AttachEvent {
                pane_id,
                tab_id,
                workspace_id,
                extra: extra.to_string(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_attach failed: {}", e))?;

        Ok(resp.into_inner().extra)
    }

    pub async fn deactivate_session(&self, pane: &str, pane_id: i32) {
        let mut sessions = self.active_sessions.lock().await;
        if let Some(panes) = sessions.get_mut(pane) {
            panes.remove(&pane_id);
        }
    }

    pub async fn has_session(&self, pane: &str, pane_id: i32) -> bool {
        let sessions = self.active_sessions.lock().await;
        sessions.get(pane).map_or(false, |panes| panes.contains(&pane_id))
    }

    pub async fn on_destroy(&self, pane: &str, pane_id: i32, reason: &str) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        client
            .on_destroy(DestroyEvent {
                pane_id,
                reason: reason.to_string(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_destroy failed: {}", e))?;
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
        let mut client = entry.client.clone();
        client
            .on_resize(ResizeEvent {
                pane_id,
                cols: cols as u32,
                rows: rows as u32,
                width_px: width_px as u32,
                height_px: height_px as u32,
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_resize failed: {}", e))?;
        Ok(())
    }

    pub async fn on_focus(&self, pane: &str, pane_id: i32) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        client
            .on_focus(FocusEvent {
                pane_id,
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_focus failed: {}", e))?;
        Ok(())
    }

    pub async fn init_stream(
        &self,
        pane: &str,
        pane_id: i32,
    ) -> Result<(
        broadcast::Sender<PaneOutputEvent>,
        tonic::Streaming<OutputEvent>,
    )> {
        let entry = self.entry_for_pane(pane)?;
        let mut stream_client = entry.stream_client.as_ref()
            .ok_or_else(|| anyhow::anyhow!("addon '{}' does not support output streaming", pane))?
            .clone();
        let stream = stream_client
            .subscribe_output(SubscribeRequest { pane_id })
            .await
            .map_err(|e| anyhow::anyhow!("subscribe_output failed: {}", e))?
            .into_inner();

        let (tx, _rx) = broadcast::channel(256);

        Ok((tx, stream))
    }

    pub async fn write_input(&self, pane: &str, pane_id: i32, data: &[u8]) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();

        client
            .execute_command(CommandRequest {
                pane_id,
                command: "input".to_string(),
                payload: data.to_vec(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("write_input failed: {}", e))?;

        Ok(())
    }
}
