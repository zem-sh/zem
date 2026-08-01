use std::collections::HashMap;
use std::sync::Arc;
use std::sync::Mutex as StdMutex;
use base64::Engine;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;
use tokio::sync::Mutex;

use crate::builders::{
    AppEventHandler, CommandHandler, OnAttach, OnCreate, OnDestroy, OnResize, SubscribeOutput,
};
use crate::context::AddonContext;
use crate::types::JsonMessage;

// ---------------------------------------------------------------------------
// PaneLifecycle (internal)
// ---------------------------------------------------------------------------

pub(crate) struct PaneLifecycle {
    pub on_create: Option<OnCreate>,
    pub on_destroy: Option<OnDestroy>,
    pub on_attach: Option<OnAttach>,
    pub on_resize: Option<OnResize>,
    pub subscribe_output: Option<SubscribeOutput>,
}

impl Clone for PaneLifecycle {
    fn clone(&self) -> Self {
        Self {
            on_create: self.on_create.clone(),
            on_destroy: self.on_destroy.clone(),
            on_attach: self.on_attach.clone(),
            on_resize: self.on_resize.clone(),
            subscribe_output: self.subscribe_output.clone(),
        }
    }
}

// ---------------------------------------------------------------------------
// JsonServer (internal)
// ---------------------------------------------------------------------------

pub(crate) struct JsonServer {
    pub commands: HashMap<String, CommandHandler>,
    pub pane_lifecycle: HashMap<String, PaneLifecycle>,
    pub pane_collections: HashMap<String, String>,
    pub app_events: HashMap<String, AppEventHandler>,
    pub ctx: Arc<Mutex<AddonContext>>,
    pub panes: Arc<StdMutex<HashMap<i32, String>>>,
}

impl JsonServer {
    pub fn handle_message(&self, msg: JsonMessage) -> JsonMessage {
        let method = match &msg.method {
            Some(m) => m.as_str(),
            None => return JsonMessage {
                id: msg.id,
                method: None,
                params: None,
                result: None,
                error: Some("missing method".to_string()),
            },
        };

        let params = msg.params.unwrap_or(serde_json::Value::Null);
        let result = match method {
            "on_create" => self.handle_on_create(params),
            "on_attach" => self.handle_on_attach(params),
            "on_destroy" => self.handle_on_destroy(params),
            "on_resize" => self.handle_on_resize(params),
            "on_focus" | "on_blur" => Ok(serde_json::Value::Null),
            "on_app_event" => self.handle_on_app_event(params),
            "execute_command" => self.handle_execute_command(params),
            _ => Err(format!("unknown method: {}", method)),
        };

        match result {
            Ok(r) => JsonMessage {
                id: msg.id,
                method: None,
                params: None,
                result: Some(r),
                error: None,
            },
            Err(e) => JsonMessage {
                id: msg.id,
                method: None,
                params: None,
                result: None,
                error: Some(e),
            },
        }
    }

    fn handle_on_create(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
        let pane = params.get("pane").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let cwd = params.get("cwd").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let extra = params.get("extra")
            .and_then(|v| {
                if v.is_string() {
                    serde_json::from_str(v.as_str()?).ok()
                } else {
                    Some(v.clone())
                }
            })
            .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));

        tracing::info!("on_create pane {}", pane_id);

        let collection = self.pane_collections.get(&pane).cloned().unwrap_or_default();

        // Register pane immediately so subscribe_output can find it
        self.panes.lock().unwrap().insert(pane_id, pane.clone());

        let ctx_clone = self.ctx.clone();
        let lifecycle = self.pane_lifecycle.get(&pane).cloned();

        tokio::spawn(async move {
            let mut ctx = ctx_clone.lock().await;
            ctx.set_pane_id(pane_id);
            if let Some(ref lc) = lifecycle {
                if let Some(ref on_create) = lc.on_create {
                    if let Err(e) = on_create(pane_id, &cwd, &extra, &mut ctx).await {
                        tracing::warn!("on_create failed: {}", e);
                    }
                }
            }
        });

        Ok(serde_json::json!({
            "extra": "",
            "collection": collection,
        }))
    }

    fn handle_on_attach(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
        let pane = params.get("pane").and_then(|v| v.as_str()).unwrap_or("").to_string();

        tracing::info!("on_attach pane {}", pane_id);

        let ctx_clone = self.ctx.clone();
        let lifecycle = self.pane_lifecycle.get(&pane).cloned();

        tokio::spawn(async move {
            let mut ctx = ctx_clone.lock().await;
            ctx.set_pane_id(pane_id);
            if let Some(ref lc) = lifecycle {
                if let Some(ref on_attach) = lc.on_attach {
                    if let Err(e) = on_attach(pane_id, &mut ctx).await {
                        tracing::warn!("on_attach failed: {}", e);
                    }
                }
            }
        });

        Ok(serde_json::json!({
            "extra": "",
        }))
    }

    fn handle_on_destroy(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
        let pane = params.get("pane").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let reason = params.get("reason").and_then(|v| v.as_str()).unwrap_or("").to_string();

        tracing::info!("on_destroy pane {} ({})", pane_id, reason);

        let ctx_clone = self.ctx.clone();
        let lifecycle = self.pane_lifecycle.get(&pane).cloned();
        let panes_clone = self.panes.clone();

        tokio::spawn(async move {
            panes_clone.lock().unwrap().remove(&pane_id);
            let mut ctx = ctx_clone.lock().await;
            if let Some(ref lc) = lifecycle {
                if let Some(ref on_destroy) = lc.on_destroy {
                    if let Err(e) = on_destroy(pane_id, &reason, &mut ctx).await {
                        tracing::warn!("on_destroy failed: {}", e);
                    }
                }
            }
        });

        Ok(serde_json::Value::Null)
    }

    fn handle_on_resize(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
        let pane = params.get("pane").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let cols = params.get("cols").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        let rows = params.get("rows").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        let width_px = params.get("width_px").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        let height_px = params.get("height_px").and_then(|v| v.as_u64()).unwrap_or(0) as u16;

        tracing::info!("on_resize pane {} -> {}x{} ({}x{})", pane_id, cols, rows, width_px, height_px);

        let ctx_clone = self.ctx.clone();
        let lifecycle = self.pane_lifecycle.get(&pane).cloned();

        tokio::spawn(async move {
            let mut ctx = ctx_clone.lock().await;
            ctx.set_pane_id(pane_id);
            if let Some(ref lc) = lifecycle {
                if let Some(ref on_resize) = lc.on_resize {
                    if let Err(e) = on_resize(pane_id, cols, rows, width_px, height_px, &mut ctx).await {
                        tracing::warn!("on_resize failed: {}", e);
                    }
                }
            }
        });

        Ok(serde_json::Value::Null)
    }

    fn handle_on_app_event(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let event_type = params.get("event_type").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let payload = params.get("payload").cloned().unwrap_or(serde_json::Value::Null);

        let ctx_clone = self.ctx.clone();
        let handler = self.app_events.get(&event_type).cloned();

        tokio::spawn(async move {
            if let Some(ref handler) = handler {
                let mut ctx = ctx_clone.lock().await;
                if let Err(e) = handler(payload, &mut ctx).await {
                    tracing::warn!("app event handler failed: {}", e);
                }
            }
        });

        Ok(serde_json::Value::Null)
    }

    fn handle_execute_command(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
        let pane = params.get("pane").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let command = params.get("command").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let cwd = params.get("cwd").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let payload_b64 = params.get("payload").and_then(|v| v.as_str()).unwrap_or("");

        let payload = base64::engine::general_purpose::STANDARD.decode(payload_b64).unwrap_or_default();
        let payload_str = String::from_utf8_lossy(&payload).to_string();

        let handler = if pane.is_empty() {
            self.commands.get(&command).cloned()
                .ok_or_else(|| format!("unknown command: {}", command))?
        } else {
            let key = format!("{}.{}", pane, command);
            self.commands.get(&key).cloned()
                .ok_or_else(|| format!("unknown command: {}.{}", pane, command))?
        };

        let ctx_clone = self.ctx.clone();

        let (tx, rx) = tokio::sync::oneshot::channel();
        tokio::spawn(async move {
            let result = {
                let mut ctx = ctx_clone.lock().await;
                ctx.set_pane_id(pane_id);
                ctx.set_resolved_cwd(&cwd);
                ctx.payload = payload;
                handler(Some(&payload_str), &mut ctx).await
            };
            let _ = tx.send(result);
        });

        let result = tokio::task::block_in_place(|| {
            tokio::runtime::Handle::current().block_on(rx)
        }).map_err(|e| format!("channel error: {}", e))?;

        match result {
            Ok(v) => {
                let payload = serde_json::to_vec(&v).unwrap_or_default();
                Ok(serde_json::json!({
                    "is_final": true,
                    "payload": base64::engine::general_purpose::STANDARD.encode(&payload),
                    "error": "",
                }))
            }
            Err(e) => Ok(serde_json::json!({
                "is_final": true,
                "payload": "",
                "error": e,
            })),
        }
    }

    async fn forward_output_events(
        &self,
        params: serde_json::Value,
        writer: &mut (impl AsyncWriteExt + Unpin),
    ) -> Result<(), String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;

        let pane_name = {
            let panes = self.panes.lock().unwrap();
            panes.get(&pane_id).cloned().unwrap_or_default()
        };

        let lifecycle = self.pane_lifecycle.get(&pane_name).cloned();
        let subscribe = lifecycle.as_ref()
            .and_then(|lc| lc.subscribe_output.clone())
            .ok_or_else(|| "subscribe_output not implemented".to_string())?;

        let mut ctx = self.ctx.lock().await;
        let mut rx = subscribe(pane_id, &mut ctx).await?;
        drop(ctx);

        while let Some(event) = rx.recv().await {
            let msg = JsonMessage {
                id: None,
                method: Some("output_event".to_string()),
                params: Some(serde_json::to_value(&event).unwrap_or_default()),
                result: None,
                error: None,
            };
            let mut line = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
            line.push('\n');
            writer.write_all(line.as_bytes()).await.map_err(|e| e.to_string())?;
            writer.flush().await.map_err(|e| e.to_string())?;
        }

        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Connection handler (internal)
// ---------------------------------------------------------------------------

pub(crate) async fn handle_connection(stream: UnixStream, server: Arc<JsonServer>) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let (reader, mut writer) = stream.into_split();
    let mut reader = AsyncBufReader::new(reader);
    let mut line = String::new();

    loop {
        line.clear();
        match reader.read_line(&mut line).await {
            Ok(0) => break,
            Ok(_) => {
                let msg: JsonMessage = match serde_json::from_str(&line) {
                    Ok(m) => m,
                    Err(e) => {
                        tracing::warn!("Failed to parse message: {}", e);
                        continue;
                    }
                };

                // subscribe_output is a streaming operation that takes over the connection
                if msg.method.as_deref() == Some("subscribe_output") {
                    let params = msg.params.unwrap_or(serde_json::Value::Null);

                    let response = JsonMessage {
                        id: msg.id,
                        method: None,
                        params: None,
                        result: Some(serde_json::json!({})),
                        error: None,
                    };
                    let mut response_line = serde_json::to_string(&response)?;
                    response_line.push('\n');
                    writer.write_all(response_line.as_bytes()).await?;
                    writer.flush().await?;

                    if let Err(e) = server.forward_output_events(params, &mut writer).await {
                        tracing::warn!("output forwarding failed: {}", e);
                    }
                    break;
                }

                let response = server.handle_message(msg);

                let mut response_line = serde_json::to_string(&response)?;
                response_line.push('\n');
                writer.write_all(response_line.as_bytes()).await?;
                writer.flush().await?;
            }
            Err(e) => {
                tracing::warn!("Read error: {}", e);
                break;
            }
        }
    }

    Ok(())
}
