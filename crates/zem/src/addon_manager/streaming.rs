use anyhow::Result;
use tokio::sync::mpsc;

use zem_addon_protocol::AddonError;

use crate::PaneOutputEvent;

use super::{stream_manager::StreamKind, AddonManager};

impl AddonManager {
    pub async fn on_create(
        &self,
        pane_id: i32,
        _tab_id: i32,
        _session_id: i32,
        cwd: Option<&str>,
        extra: &str,
        pane: &str,
    ) -> Result<(String, Option<String>), AddonError> {
        let entry = self
            .entry_for_pane(pane)
            .map_err(|e| AddonError::internal(e.to_string()))?;
        let short_key = entry.manifest.short_key().to_string();
        // Addons address panes by name; the host keys them by qualified id.
        let pane_name = crate::types::pane_name(pane);

        let resp = self
            .client_request(
                &short_key,
                "on_create",
                serde_json::json!({
                    "pane_id": pane_id,
                    "pane": pane_name,
                    "cwd": cwd.unwrap_or(""),
                    "extra": extra,
                }),
            )
            .await?;

        {
            let mut sessions = self.active_sessions.lock().await;
            sessions
                .entry(pane.to_string())
                .or_default()
                .insert(pane_id);
        }

        tracing::info!(
            pane_id = pane_id,
            addon = %short_key,
            pane_kind = %pane,
            "addon pane session created"
        );

        let collection = resp
            .get("collection")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        let extra_str = resp
            .get("extra")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        Ok((extra_str, collection))
    }

    pub async fn on_destroy(
        &self,
        pane: &str,
        pane_id: i32,
        reason: &str,
    ) -> Result<(), AddonError> {
        let entry = match self.entry_for_pane(pane) {
            Ok(e) => e,
            Err(e) => {
                tracing::warn!("on_destroy: {}: {}", pane_id, e);
                self.end_pane_session(pane, pane_id).await;
                self.stream_manager().unregister_all(pane_id).await;
                return Err(AddonError::internal(e.to_string()));
            }
        };
        let short_key = entry.manifest.short_key().to_string();
        let result = self
            .client_request(
                &short_key,
                "on_destroy",
                serde_json::json!({
                    "pane_id": pane_id,
                    "pane": crate::types::pane_name(pane),
                    "reason": reason,
                }),
            )
            .await;
        // Teardown must release the stream owner even when the addon is
        // gone; otherwise a deleted pane can block every later origin open.
        self.end_pane_session(pane, pane_id).await;
        self.stream_manager().unregister_all(pane_id).await;
        if let Err(error) = result {
            tracing::warn!("on_destroy failed for pane {}: {}", pane_id, error);
            return Err(error);
        }
        Ok(())
    }

    /// Whether the addon still has a session for this pane. `on_create` records
    /// one and `end_pane_session` forgets it, so an attach can tell joining a
    /// live session from starting a new one — a second PTY on the same pane
    /// replays the previous screen and interleaves both outputs.
    pub async fn has_pane_session(&self, pane: &str, pane_id: i32) -> bool {
        self.active_sessions
            .lock()
            .await
            .get(pane)
            .is_some_and(|ids| ids.contains(&pane_id))
    }

    /// Guard that serialises checking for a pane's session with creating one.
    /// Two attaches to the same pane would otherwise both see "no session" and
    /// start two PTYs on it.
    pub async fn session_create_lock(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.session_create_lock.lock().await
    }

    /// Forget a pane's session: it ended, so the next attach has to start one.
    pub async fn end_pane_session(&self, pane: &str, pane_id: i32) {
        let mut sessions = self.active_sessions.lock().await;
        if let Some(ids) = sessions.get_mut(pane) {
            ids.remove(&pane_id);
            if ids.is_empty() {
                sessions.remove(pane);
            }
        }
    }

    pub async fn on_resize(
        &self,
        pane: &str,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), AddonError> {
        let entry = self
            .entry_for_pane(pane)
            .map_err(|e| AddonError::internal(e.to_string()))?;
        let short_key = entry.manifest.short_key().to_string();
        self.client_request(
            &short_key,
            "on_resize",
            serde_json::json!({
                "pane_id": pane_id,
                "pane": crate::types::pane_name(pane),
                "cols": cols,
                "rows": rows,
                "width_px": width_px,
                "height_px": height_px,
            }),
        )
        .await?;
        Ok(())
    }

    pub async fn init_stream(
        &self,
        pane: &str,
        pane_id: i32,
    ) -> Result<(mpsc::Receiver<PaneOutputEvent>, u64), AddonError> {
        self.init_stream_with_kind(pane, pane_id, StreamKind::Pane)
            .await
    }

    /// Subscribe with an explicit protocol kind. The attach lock makes the
    /// ownership check and registration one operation: a server origin cannot
    /// race a WebSocket client into consuming the same serve frames.
    pub async fn init_stream_with_kind(
        &self,
        pane: &str,
        pane_id: i32,
        kind: StreamKind,
    ) -> Result<(mpsc::Receiver<PaneOutputEvent>, u64), AddonError> {
        let _attach = self.stream_attach_lock.lock().await;
        if kind == StreamKind::Serve && self.stream_manager().has_stream(pane_id).await {
            return Err(AddonError::permission_denied(format!(
                "pane {pane_id} already has a pane-stream client"
            )));
        }
        if kind == StreamKind::Pane && self.stream_manager().has_serve_stream(pane_id).await {
            return Err(AddonError::permission_denied(format!(
                "pane {pane_id} already has a server origin; close it before attaching"
            )));
        }
        let entry = self
            .entry_for_pane(pane)
            .map_err(|e| AddonError::internal(e.to_string()))?;
        let client = entry.client.clone();
        let short_key = entry.manifest.short_key().to_string();

        if self.is_dead(&short_key).await {
            return Err(AddonError::process_dead(format!(
                "addon '{}' is unavailable (it stopped responding)",
                short_key
            )));
        }

        let rx = client.subscribe_output(pane_id).await.map_err(|e| {
            if let Some(ae) = e.downcast_ref::<AddonError>() {
                return ae.clone();
            }
            AddonError::process_dead(format!("addon '{}' stopped responding: {:#}", short_key, e))
        })?;

        let (tx, output_rx) = mpsc::channel(256);
        let stream_id = self
            .stream_manager()
            .register_with_kind(pane_id, tx.clone(), kind)
            .await;

        let stream_mgr = self.stream_manager().clone();
        let client_resize = client.clone();
        let pane_clone = crate::types::pane_name(pane).to_string();
        let sessions = self.active_sessions.clone();
        let pane_kind = pane.to_string();
        tokio::spawn(async move {
            let mut rx = rx;
            while let Some(event) = rx.recv().await {
                if event.exited {
                    // The pane's process is gone: a later attach has to start
                    // a session instead of joining this one.
                    let mut sessions = sessions.lock().await;
                    if let Some(ids) = sessions.get_mut(&pane_kind) {
                        ids.remove(&pane_id);
                    }
                }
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
                    .request(
                        "on_resize",
                        serde_json::json!({
                            "pane_id": pane_id,
                            "pane": pane_clone,
                            "cols": size.cols,
                            "rows": size.rows,
                            "width_px": size.width_px,
                            "height_px": size.height_px,
                        }),
                    )
                    .await;
            }
        });

        Ok((output_rx, stream_id))
    }

    pub async fn write_input(
        &self,
        pane: &str,
        pane_id: i32,
        data: &[u8],
        context: &zem_addon_protocol::ExecutionContext,
    ) -> Result<(), AddonError> {
        let entry = self
            .entry_for_pane(pane)
            .map_err(|e| AddonError::internal(e.to_string()))?;
        let short_key = entry.manifest.short_key().to_string();
        let meta = zem_addon_protocol::InputRequestMeta {
            pane_id,
            pane: crate::types::pane_name(pane).to_string(),
            cwd: String::new(),
            context: context.clone(),
        };

        // Keystrokes go on the addon's input connection: on the shared one they
        // queue behind whatever query is in flight, which is what made typing
        // lag behind a busy pane. Protocol 9+ addons accept raw binary frames;
        // older addons keep the legacy base64 JSON request.
        if entry.manifest.min_zem_protocol_version >= 9 {
            self.input_write(&short_key, &meta, data).await?;
            return Ok(());
        }

        use base64::Engine;
        self.input_request(
            &short_key,
            "write_input",
            serde_json::json!({
                "pane_id": meta.pane_id,
                "pane": meta.pane,
                "cwd": meta.cwd,
                "payload": base64::engine::general_purpose::STANDARD.encode(data),
                "context": meta.context,
            }),
        )
        .await?;

        Ok(())
    }
}
