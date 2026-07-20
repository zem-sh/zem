// AddonDb service - internal Unix socket service for addon processes.
// Addons communicate via JSON-over-UnixSocket protocol (see zem-addon-sdk).

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::UnixListener;

use crate::addon_manager::json_protocol::JsonMessage;
use crate::addon_manager::AddonManager;
use crate::db::Database;

pub struct AddonDbServiceImpl {
    pub db: std::sync::Arc<Database>,
    pub addon_manager: std::sync::Arc<AddonManager>,
    pub event_tx: tokio::sync::broadcast::Sender<crate::types::Event>,
}

impl AddonDbServiceImpl {
    pub fn new(db: std::sync::Arc<Database>, addon_manager: std::sync::Arc<AddonManager>, event_tx: tokio::sync::broadcast::Sender<crate::types::Event>) -> Self {
        Self { db, addon_manager, event_tx }
    }
}

pub async fn serve_addon_db(
    service: AddonDbServiceImpl,
    socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let listener = UnixListener::bind(socket_path)?;
    tracing::info!("AddonDb socket listening on {}", socket_path);

    loop {
        let (stream, _addr) = listener.accept().await?;
        let db = service.db.clone();
        let addon_manager = service.addon_manager.clone();
        let event_tx = service.event_tx.clone();

        tokio::spawn(async move {
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let mut line = String::new();

            loop {
                line.clear();
                match reader.read_line(&mut line).await {
                    Ok(0) => break,
                    Ok(_) => {
                        let msg: JsonMessage = match serde_json::from_str(&line) {
                            Ok(m) => m,
                            Err(e) => {
                                tracing::warn!("AddonDb: failed to parse message: {}", e);
                                continue;
                            }
                        };

                        let response = handle_request(&db, &addon_manager, &event_tx, msg).await;
                        let mut response_line = serde_json::to_string(&response)?;
                        response_line.push('\n');
                        writer.write_all(response_line.as_bytes()).await?;
                        writer.flush().await?;
                    }
                    Err(e) => {
                        tracing::warn!("AddonDb: read error: {}", e);
                        break;
                    }
                }
            }
            Ok::<(), Box<dyn std::error::Error + Send + Sync>>(())
        });
    }
}

async fn handle_request(db: &Database, addon_manager: &AddonManager, event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>, msg: JsonMessage) -> JsonMessage {
    let method = match &msg.method {
        Some(m) => m.as_str(),
        None => {
            return JsonMessage {
                id: msg.id,
                method: None,
                params: None,
                result: None,
                error: Some("missing method".to_string()),
            };
        }
    };

    let params = msg.params.unwrap_or(serde_json::Value::Null);
    let result = match method {
        "get_data" => handle_get_data(db, &params).await,
        "append_data" => handle_append_data(db, &params).await,
        "set_addon_data" => handle_set_addon_data(db, &params).await,
        "set_status" => handle_set_status(db, &params).await,
        "set_extra" => handle_set_extra(db, &params).await,
        "get_extra" => handle_get_extra(db, &params).await,
        "set_cwd" => handle_set_cwd(db, &params).await,
        "notify" => handle_notify(db, &params).await,
        "update_addon_status" => handle_update_addon_status(addon_manager, event_tx, &params).await,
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

async fn handle_get_data(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let addon_id = params.get("addon_id").and_then(|v| v.as_str()).unwrap_or("");
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).map(|v| v as i32);
    let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("data");
    let from_seq = params.get("from_seq").and_then(|v| v.as_i64()).unwrap_or(0);
    let limit = params.get("limit").and_then(|v| v.as_i64()).unwrap_or(0);

    let rows = db.get_addon_data(addon_id, pane_id, key, from_seq, limit)
        .await
        .map_err(|e| e.to_string())?;

    use base64::Engine;
    let rows: Vec<serde_json::Value> = rows.into_iter().map(|(seq, data)| {
        serde_json::json!({
            "seq": seq,
            "data": base64::engine::general_purpose::STANDARD.encode(&data),
        })
    }).collect();

    Ok(serde_json::json!({ "rows": rows }))
}

async fn handle_append_data(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let addon_id = params.get("addon_id").and_then(|v| v.as_str()).unwrap_or("");
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).map(|v| v as i32);
    let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("data");
    let data_b64 = params.get("data").and_then(|v| v.as_str()).unwrap_or("");

    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD.decode(data_b64)
        .map_err(|e| e.to_string())?;

    db.append_addon_data(addon_id, pane_id, key, &data)
        .await
        .map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

async fn handle_set_status(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let status = params.get("status").and_then(|v| v.as_str()).unwrap_or("idle");

    db.set_pane_status(pane_id, status)
        .await
        .map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

async fn handle_set_extra(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let extra = params.get("extra").and_then(|v| v.as_str()).unwrap_or("{}");

    db.set_pane_extra(pane_id, extra)
        .await
        .map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

async fn handle_get_extra(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;

    let pane = db.get_pane(pane_id)
        .await
        .map_err(|e| e.to_string())?;

    let extra = pane.map(|p| p.extra.to_string()).unwrap_or_else(|| "{}".to_string());

    Ok(serde_json::json!({ "extra": extra }))
}

async fn handle_set_cwd(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let cwd = params.get("cwd").and_then(|v| v.as_str()).unwrap_or("");

    db.set_pane_cwd(pane_id, cwd)
        .await
        .map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

async fn handle_set_addon_data(db: &Database, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let addon_id = params.get("addon_id").and_then(|v| v.as_str()).unwrap_or("");
    let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("data");
    let data_b64 = params.get("data").and_then(|v| v.as_str()).unwrap_or("");

    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD.decode(data_b64)
        .map_err(|e| e.to_string())?;

    // Delete old data and insert new (replace semantics)
    let mut tx = db.pool().begin().await.map_err(|e| e.to_string())?;
    sqlx::query("DELETE FROM addon_data WHERE addon_id = ?1 AND pane_id IS NULL AND key = ?2")
        .bind(addon_id)
        .bind(key)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("INSERT INTO addon_data (addon_id, pane_id, key, data) VALUES (?1, NULL, ?2, ?3)")
        .bind(addon_id)
        .bind(key)
        .bind(&data)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    tx.commit().await.map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

async fn handle_notify(_db: &Database, _params: &serde_json::Value) -> Result<serde_json::Value, String> {
    // Notifications are handled via the event system
    Ok(serde_json::Value::Null)
}

async fn handle_update_addon_status(addon_manager: &AddonManager, event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>, params: &serde_json::Value) -> Result<serde_json::Value, String> {
    let addon_id = params.get("addon_id").and_then(|v| v.as_str()).unwrap_or("");
    let status_id = params.get("status_id").and_then(|v| v.as_str()).unwrap_or("");
    let data = params.get("data").cloned().unwrap_or(serde_json::Value::Null);

    // Extract view from data
    let view = data.get("view")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter().filter_map(|e| {
                Some(crate::addon_manager::StatusElement {
                    element_type: e.get("type").and_then(|v| v.as_str()).unwrap_or("text").to_string(),
                    value: e.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    color: e.get("color").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                })
            }).collect()
        })
        .unwrap_or_default();

    let options_json = data.get("options_json")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let action = data.get("action").cloned();

    addon_manager.update_status(addon_id, status_id, view, &options_json, action.as_ref())
        .await
        .map_err(|e| e.to_string())?;

    // Broadcast addon_status_updated event
    let _ = event_tx.send(crate::types::Event {
        event_type: "addon_status_updated".to_string(),
        payload: serde_json::json!({
            "addon_id": addon_id,
            "status_id": status_id,
        }).to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
        workspace_id: None,
    });

    Ok(serde_json::Value::Null)
}
