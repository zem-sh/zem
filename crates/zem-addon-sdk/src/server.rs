use std::collections::HashMap;
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;
use tokio::sync::{mpsc, Mutex};

use crate::builders::{
    AppEventHandler, CommandHandler, OnAttach, OnDestroy, OnCreate, SubscribeOutput,
};
use crate::context::AddonContext;

// ---------------------------------------------------------------------------
// JSON protocol messages (internal)
// ---------------------------------------------------------------------------

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub(crate) struct JsonMessage {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

// ---------------------------------------------------------------------------
// PaneLifecycle (internal)
// ---------------------------------------------------------------------------

pub(crate) struct PaneLifecycle {
    pub on_create: Option<OnCreate>,
    pub on_destroy: Option<OnDestroy>,
    pub on_attach: Option<OnAttach>,
    pub subscribe_output: Option<SubscribeOutput>,
}

impl Clone for PaneLifecycle {
    fn clone(&self) -> Self {
        Self {
            on_create: self.on_create.clone(),
            on_destroy: self.on_destroy.clone(),
            on_attach: self.on_attach.clone(),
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
    pub panes: Arc<Mutex<HashMap<i32, String>>>,
    pub output_tx: Arc<mpsc::Sender<crate::types::OutputEvent>>,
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
            "subscribe_output" => self.handle_subscribe_output(params),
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

        let panes_clone = self.panes.clone();
        let pane_for_map = pane.clone();
        tokio::spawn(async move {
            panes_clone.lock().await.insert(pane_id, pane_for_map);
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
            panes_clone.lock().await.remove(&pane_id);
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

    fn handle_on_resize(&self, _params: serde_json::Value) -> Result<serde_json::Value, String> {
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
        let payload_b64 = params.get("payload").and_then(|v| v.as_str()).unwrap_or("");

        use base64::Engine;
        let payload = base64::engine::general_purpose::STANDARD.decode(payload_b64).unwrap_or_default();

        if pane.is_empty() {
            return Err("pane is required".to_string());
        }

        let key = format!("{}.{}", pane, command);
        let handler = self.commands.get(&key).cloned()
            .ok_or_else(|| format!("unknown command: {}.{}", pane, command))?;

        let ctx_clone = self.ctx.clone();
        let pane_clone = pane.clone();

        let (tx, rx) = tokio::sync::oneshot::channel();
        tokio::spawn(async move {
            let result = {
                let mut ctx = ctx_clone.lock().await;
                ctx.set_pane_id(pane_id);
                ctx.payload = payload;
                handler(Some(&pane_clone), &mut ctx).await
            };
            let _ = tx.send(result);
        });

        let result = tokio::task::block_in_place(|| {
            tokio::runtime::Handle::current().block_on(rx)
        }).map_err(|e| format!("channel error: {}", e))?;

        match result {
            Ok(v) => {
                let payload = serde_json::to_vec(&v).unwrap_or_default();
                use base64::Engine;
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

    fn handle_subscribe_output(&self, params: serde_json::Value) -> Result<serde_json::Value, String> {
        let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;

        let panes = self.panes.clone();
        let pane_name = {
            let panes = panes.clone();
            let rt = tokio::runtime::Handle::current();
            rt.block_on(async { panes.lock().await.get(&pane_id).cloned().unwrap_or_default() })
        };

        let ctx_clone = self.ctx.clone();
        let lifecycle = self.pane_lifecycle.get(&pane_name).cloned();

        if let Some(ref lc) = lifecycle {
            if let Some(ref subscribe) = lc.subscribe_output {
                let rt = tokio::runtime::Handle::current();
                let rx = rt.block_on(async {
                    let mut ctx = ctx_clone.lock().await;
                    subscribe(pane_id, &mut ctx).await
                })?;

                let output_tx = self.output_tx.clone();
                tokio::spawn(async move {
                    let mut rx = rx;
                    while let Some(event) = rx.recv().await {
                        let _ = output_tx.send(event).await;
                    }
                });

                return Ok(serde_json::json!({}));
            }
        }

        Err("subscribe_output not implemented".to_string())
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
