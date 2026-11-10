// AddonDb service - internal Unix socket service for addon processes.
// Addons communicate via JSON-over-UnixSocket protocol (see zem-addon-sdk).

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::UnixListener;

use crate::addon_manager::AddonManager;
use crate::api::context::{AppContext, LogBuffer, LogField, LogRecord, MAX_LOG_BUFFER};
use crate::api::helpers::{build_event, resolve_cwd_from_project, resolve_project_cwd};
use crate::db::Database;
use crate::types::UserRole;
use zem_addon_protocol::framing::write_message;
use zem_addon_protocol::JsonMessage;

pub struct AddonDbServiceImpl {
    pub db: std::sync::Arc<Database>,
    pub addon_manager: std::sync::Arc<AddonManager>,
    pub event_tx: tokio::sync::broadcast::Sender<crate::types::Event>,
    pub data_dir: std::path::PathBuf,
    pub log_tx: tokio::sync::broadcast::Sender<LogRecord>,
    pub log_buffer: LogBuffer,
    /// Full app context shared with the REST API — used by the `close_pane`
    /// RPC so addon-initiated pane closes run through the same engine as the
    /// HTTP layout API.
    pub ctx: std::sync::Arc<AppContext>,
}

impl AddonDbServiceImpl {
    pub fn new(
        db: std::sync::Arc<Database>,
        addon_manager: std::sync::Arc<AddonManager>,
        event_tx: tokio::sync::broadcast::Sender<crate::types::Event>,
        data_dir: std::path::PathBuf,
        log_tx: tokio::sync::broadcast::Sender<LogRecord>,
        log_buffer: LogBuffer,
        ctx: std::sync::Arc<AppContext>,
    ) -> Self {
        Self {
            db,
            addon_manager,
            event_tx,
            data_dir,
            log_tx,
            log_buffer,
            ctx,
        }
    }
}

pub async fn serve_addon_db(
    service: AddonDbServiceImpl,
    socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let listener = UnixListener::bind(socket_path)?;
    tracing::info!("AddonDb socket listening on {}", socket_path);
    let last_broadcast: std::sync::Arc<Mutex<HashMap<String, String>>> = Default::default();

    loop {
        let (stream, _addr) = listener.accept().await?;
        let db = service.db.clone();
        let addon_manager = service.addon_manager.clone();
        let event_tx = service.event_tx.clone();
        let data_dir = service.data_dir.clone();
        let log_tx = service.log_tx.clone();
        let log_buffer = service.log_buffer.clone();
        let ctx = service.ctx.clone();
        let throttle = last_broadcast.clone();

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

                        let response = handle_request(
                            &db,
                            &addon_manager,
                            &event_tx,
                            &data_dir,
                            &throttle,
                            &log_tx,
                            &log_buffer,
                            &ctx,
                            msg,
                        )
                        .await;
                        write_message(&mut writer, &response).await?;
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

async fn handle_request(
    db: &Database,
    addon_manager: &Arc<AddonManager>,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    data_dir: &Path,
    last_broadcast: &std::sync::Arc<Mutex<HashMap<String, String>>>,
    log_tx: &tokio::sync::broadcast::Sender<LogRecord>,
    log_buffer: &LogBuffer,
    ctx: &std::sync::Arc<AppContext>,
    msg: JsonMessage,
) -> JsonMessage {
    let method = match &msg.method {
        Some(m) => m.as_str(),
        None => {
            return JsonMessage {
                id: msg.id,
                method: None,
                params: None,
                result: None,
                error: Some(zem_addon_protocol::AddonError::internal("missing method")),
            };
        }
    };

    let params = msg.params.unwrap_or(serde_json::Value::Null);
    let result = match method {
        "get_data" => handle_get_data(db, &params).await,
        "append_data" => handle_append_data(db, &params).await,
        "set_addon_data" => handle_set_addon_data(db, &params).await,
        "set_status" => handle_set_status(db, event_tx, &params).await,
        "set_extra" => handle_set_extra(db, event_tx, &params).await,
        "set_pane_collection" => {
            handle_set_pane_collection(db, addon_manager, event_tx, &params).await
        }
        "get_extra" => handle_get_extra(db, &params).await,
        "set_temp_name" => handle_set_temp_name(db, event_tx, &params).await,
        "set_temp_icon" => handle_set_temp_icon(db, addon_manager, event_tx, &params).await,
        "set_cwd" => handle_set_cwd(db, addon_manager, event_tx, &params).await,
        "notify" => handle_notify(db, event_tx, &params, false).await,
        "notify_if_unfocused" => handle_notify(db, event_tx, &params, true).await,
        "get_host_info" => Ok(serde_json::json!({
            "zem_version": env!("CARGO_PKG_VERSION"),
            "addon_protocol_version": zem_addon_protocol::ADDON_PROTOCOL_VERSION,
            "capabilities": crate::addon_manager::manifest::HOST_CAPABILITIES,
        })),
        "close_pane" => handle_close_pane(ctx, &params).await,
        "update_action" => {
            handle_update_action(addon_manager, event_tx, last_broadcast, &params).await
        }
        "log" => handle_log(log_tx, log_buffer, &params).await,
        "validate_path_access" => handle_validate_path_access(db, data_dir, &params).await,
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
            error: Some(zem_addon_protocol::AddonError::internal(e)),
        },
    }
}

async fn handle_get_data(
    db: &Database,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let addon_id = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let pane_id = params
        .get("pane_id")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);
    let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("data");
    let from_seq = params.get("from_seq").and_then(|v| v.as_i64()).unwrap_or(0);
    let limit = params.get("limit").and_then(|v| v.as_i64()).unwrap_or(0);

    let rows = db
        .get_addon_data(addon_id, pane_id, key, from_seq, limit)
        .await
        .map_err(|e| e.to_string())?;

    use base64::Engine;
    let rows: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|(seq, data)| {
            serde_json::json!({
                "seq": seq,
                "data": base64::engine::general_purpose::STANDARD.encode(&data),
            })
        })
        .collect();

    Ok(serde_json::json!({ "rows": rows }))
}

/// Accept a structured log record forwarded from an addon and surface it in the
/// host's log buffer + broadcast so it appears in the admin log viewer.
async fn handle_log(
    log_tx: &tokio::sync::broadcast::Sender<LogRecord>,
    log_buffer: &LogBuffer,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let source = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("addon")
        .to_string();
    let fields = params
        .get("fields")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|f| {
                    Some(LogField {
                        name: f.get("name")?.as_str()?.to_string(),
                        value: f.get("value")?.as_str()?.to_string(),
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let record = LogRecord {
        level: params
            .get("level")
            .and_then(|v| v.as_str())
            .unwrap_or("INFO")
            .to_string(),
        target: params
            .get("target")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        message: params
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        timestamp: params
            .get("timestamp")
            .and_then(|v| v.as_i64())
            .unwrap_or_else(|| chrono::Utc::now().timestamp_millis()),
        source,
        fields,
    };

    if let Ok(mut buf) = log_buffer.try_write() {
        if buf.len() >= MAX_LOG_BUFFER {
            buf.pop_front();
        }
        buf.push_back(record.clone());
    }
    let _ = log_tx.send(record);

    Ok(serde_json::Value::Null)
}

async fn handle_append_data(
    db: &Database,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let addon_id = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let pane_id = params
        .get("pane_id")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);
    let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("data");
    let data_b64 = params.get("data").and_then(|v| v.as_str()).unwrap_or("");

    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD
        .decode(data_b64)
        .map_err(|e| e.to_string())?;

    db.append_addon_data(addon_id, pane_id, key, &data)
        .await
        .map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

/// Broadcast a `pane_updated` event for a pane an addon just mutated so the
/// frontend re-fetches the pane's current state.
async fn broadcast_pane_updated(
    db: &Database,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    pane_id: i32,
) {
    if let Ok(Some(pane)) = db.get_pane_summary(pane_id).await {
        let ws_id = pane.workspace_id;
        let payload = serde_json::json!({
            "pane_id": pane.id, "tab_id": pane.tab_id, "kind": pane.kind, "name": pane.name, "workspace_id": ws_id,
        });
        let _ = event_tx.send(build_event("pane_updated", &payload, ws_id));
    }
}

async fn handle_set_status(
    db: &Database,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let requested = params
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("idle");
    if !matches!(
        requested,
        "idle" | "running" | "working" | "blocked" | "done" | "error" | "success"
    ) {
        return Err(format!("invalid pane status: {}", requested));
    }

    // A completion acknowledgement belongs to the host, not to individual
    // addons. If work transitions from running/working to idle while another
    // pane is focused in the same workspace, retain it as `done` until the
    // user checks that pane.
    if requested == "idle" {
        // Preserve an existing acknowledgement: agent cleanup may issue a
        // second idle write after the work transition. Otherwise this update
        // is atomic with the focus check, so a pane focused concurrently with
        // completion cannot be left in `done`.
        let prior = db.get_pane(pane_id).await.map_err(|e| e.to_string())?;
        match prior.as_ref().map(|p| &p.status) {
            // Keep an existing acknowledgement: a second idle write (e.g.
            // agent cleanup after the work transition) must not clear it.
            Some(crate::PaneStatus::Done) => {
                db.set_pane_status(pane_id, "done")
                    .await
                    .map_err(|e| e.to_string())?;
            }
            // Active work completing → `done` when another pane is focused
            // (so the user sees the completion), else `idle`.
            Some(crate::PaneStatus::Running | crate::PaneStatus::Working) => {
                if !db
                    .mark_pane_done_if_unfocused(pane_id)
                    .await
                    .map_err(|e| e.to_string())?
                {
                    let _ = db
                        .set_pane_idle_if_active(pane_id)
                        .await
                        .map_err(|e| e.to_string())?;
                }
            }
            // A terminal state (error / blocked / success) — or a pane already
            // idle — clears straight to idle. An error must not pin the pane:
            // once the next command finishes, the pane is back at the prompt.
            // (These states are only written by the owning addon's sequential
            // status watcher, so the unconditional write can't clobber a newer
            // running/working transition.)
            _ => {
                db.set_pane_status(pane_id, "idle")
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
    } else {
        db.set_pane_status(pane_id, requested)
            .await
            .map_err(|e| e.to_string())?;
    }

    broadcast_pane_updated(db, event_tx, pane_id).await;

    Ok(serde_json::Value::Null)
}

async fn handle_set_extra(
    db: &Database,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let extra = params.get("extra").and_then(|v| v.as_str()).unwrap_or("{}");

    db.set_pane_extra(pane_id, extra)
        .await
        .map_err(|e| e.to_string())?;

    broadcast_pane_updated(db, event_tx, pane_id).await;

    Ok(serde_json::Value::Null)
}

async fn handle_set_temp_name(
    db: &Database,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
    // An empty name clears the dynamic name so the pane falls back to its
    // defaults again.
    let value = if name.is_empty() { None } else { Some(name) };

    db.set_pane_temp_name(pane_id, value)
        .await
        .map_err(|e| e.to_string())?;

    broadcast_pane_updated(db, event_tx, pane_id).await;

    Ok(serde_json::Value::Null)
}

async fn handle_set_temp_icon(
    db: &Database,
    addon_manager: &Arc<AddonManager>,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let icon = params.get("icon").and_then(|v| v.as_str()).unwrap_or("");
    // An empty icon clears the dynamic icon so the pane falls back to its
    // defaults again.
    let value = if icon.is_empty() { None } else { Some(icon) };

    // Snapshot the pane before the write: the restore-on-clear must know
    // whether a temp icon was actually active.
    let prior = db.get_pane(pane_id).await.map_err(|e| e.to_string())?;
    let had_temp_icon = prior.as_ref().is_some_and(|p| p.temp_icon.is_some());

    db.set_pane_temp_icon(pane_id, value)
        .await
        .map_err(|e| e.to_string())?;

    // The pane's user-facing `icon` column doubles as the kind's *default*
    // icon (auto-applied at creation). The dynamic temp icon must win over
    // that default, but never over a genuinely user-chosen icon:
    //   * setting a temp icon — clear the manual icon when it is just the
    //     kind's default, so the temp icon shows;
    //   * clearing a temp icon — restore the kind's default when the manual
    //     icon is empty AND a temp icon was actually cleared (an addon calling
    //     set_temp_icon("") unconditionally must not stamp the default onto a
    //     pane whose icon the user intentionally removed).
    if let Some(pane) = prior {
        let default_icon = addon_manager.default_pane_icon(&pane.kind);
        match (value, default_icon) {
            (Some(_), Some(default)) => {
                if pane.icon.as_deref() == Some(default.as_str()) {
                    let _ = db.set_pane_icon(pane_id, None).await;
                }
            }
            (None, Some(default)) => {
                if had_temp_icon && pane.icon.is_none() {
                    let _ = db.set_pane_icon(pane_id, Some(&default)).await;
                }
            }
            _ => {}
        }
    }

    broadcast_pane_updated(db, event_tx, pane_id).await;

    Ok(serde_json::Value::Null)
}

async fn handle_set_pane_collection(
    db: &Database,
    addon_manager: &Arc<AddonManager>,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let addon_id = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let source_id = params
        .get("collection_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let enabled = params
        .get("enabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if pane_id <= 0 || addon_id.is_empty() || source_id.is_empty() {
        return Err("addon_id, pane_id, and collection_id are required".to_string());
    }

    // Resolve the addon's namespaced collection id from the manifest-owned
    // source id. Addons may only control collections they declared.
    let entry = addon_manager
        .entry_for_id(addon_id)
        .map_err(|e| e.to_string())?;
    let pane = db
        .get_pane(pane_id)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("pane {} not found", pane_id))?;
    let pane_entry = addon_manager
        .entry_for_pane(&pane.kind)
        .map_err(|e| e.to_string())?;
    if pane_entry.manifest.id != entry.manifest.id {
        return Err(format!(
            "addon '{}' cannot modify pane {} of kind '{}'",
            addon_id, pane_id, pane.kind
        ));
    }
    let collection = entry
        .manifest
        .collection
        .iter()
        .find(|collection| collection.id == source_id)
        .ok_or_else(|| {
            format!(
                "addon '{}' has not declared collection '{}'",
                addon_id, source_id
            )
        })?;
    let collection_id = format!("{}:{}", entry.manifest.id, source_id);
    // Collection rows are normally synchronized when the collections endpoint
    // is read, but addon state can be saved before that happens on startup.
    db.upsert_addon_collection(&entry.manifest.id, source_id, &collection.name)
        .await
        .map_err(|e| e.to_string())?;
    db.set_pane_collection_membership(pane_id, &collection_id, enabled)
        .await
        .map_err(|e| e.to_string())?;

    broadcast_pane_updated(db, event_tx, pane_id).await;
    let _ = event_tx.send(build_event(
        "collections_changed",
        &serde_json::json!({ "pane_id": pane_id }),
        None,
    ));
    Ok(serde_json::Value::Null)
}

async fn handle_get_extra(
    db: &Database,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;

    let pane = db.get_pane(pane_id).await.map_err(|e| e.to_string())?;

    let extra = pane
        .map(|p| p.extra.to_string())
        .unwrap_or_else(|| "{}".to_string());

    Ok(serde_json::json!({ "extra": extra }))
}

async fn handle_set_cwd(
    db: &Database,
    addon_manager: &Arc<AddonManager>,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    let cwd = params.get("cwd").and_then(|v| v.as_str()).unwrap_or("");

    // Resolve pane → tab → project once. Every decision below needs this chain,
    // and repeated navigation to the same directory (prompt redraws, structured
    // `cd` hooks, the explorer re-saving state) is the common case — it should
    // not cost a write plus a fan-out to every addon.
    let pane = if pane_id > 0 {
        db.get_pane(pane_id).await.map_err(|e| e.to_string())?
    } else {
        None
    };
    let pane_cwd_unchanged = pane
        .as_ref()
        // A NULL cwd and an empty one both mean "no directory".
        .is_some_and(|p| p.cwd.as_deref().unwrap_or("") == cwd);

    let tab = match pane.as_ref() {
        Some(p) if p.tab_id > 0 => db.get_tab(p.tab_id).await.ok().flatten(),
        _ => None,
    };
    let project_id = tab.as_ref().map(|t| t.project_id).unwrap_or(0);
    let mut project = if project_id > 0 {
        // Read errors must not fail the navigation: the pane write below is the
        // only part of this handler that must succeed.
        db.get_project(project_id).await.ok().flatten()
    } else {
        None
    };
    let project_temp_cwd_matches = project
        .as_ref()
        .is_some_and(|p| p.temp_cwd.as_deref() == Some(cwd));
    // Empty cwds are never recorded on the project (they must not wipe a
    // previous value), so a repeated empty value is a no-op there too.
    let project_cwd_unchanged = cwd.is_empty() || project_id <= 0 || project_temp_cwd_matches;

    // Nothing to write and nothing that could have changed for clients: the
    // pane already sits here and the project's auto cwd already matches.
    if pane_cwd_unchanged && project_cwd_unchanged {
        return Ok(serde_json::Value::Null);
    }

    if !pane_cwd_unchanged {
        db.set_pane_cwd(pane_id, cwd)
            .await
            .map_err(|e| e.to_string())?;
    }

    // Also track the dynamically-set cwd on the project itself so consumers
    // can fall back to it when no manual cwd is configured (auto working
    // directory). Only record non-empty cwds; never wipe a previously
    // recorded temp_cwd with an empty value.
    if project_id > 0 && !cwd.is_empty() && !project_temp_cwd_matches {
        match db.set_project_temp_cwd(project_id, cwd).await {
            Ok(()) => {
                // Keep the in-memory copy in sync so the resolved cwd below
                // reflects the write without re-reading the project.
                if let Some(p) = project.as_mut() {
                    p.temp_cwd = Some(cwd.to_string());
                }
            }
            Err(e) => tracing::warn!(
                "Failed to record temp_cwd for project {}: {}",
                project_id,
                e
            ),
        }
    }

    // Resolve workspace_id from the pane to scope the cwd_changed event. The
    // tab → project chain was already loaded above.
    let ws_id = project.as_ref().map(|p| p.workspace_id);

    // When a project has no manual cwd, its resolved working directory follows
    // the auto (temp) cwd. Notify web clients so the settings dialog's
    // "Current (auto)" directory stays live even while a terminal navigates.
    // With a manual cwd set, the project's resolved directory is unaffected by
    // pane navigation, so nothing is broadcast.
    if project_id > 0 && !cwd.is_empty() {
        let has_manual_cwd = project
            .as_ref()
            .is_some_and(|p| p.cwd.as_deref().is_some_and(|c| !c.is_empty()));
        if !has_manual_cwd {
            let payload = serde_json::json!({
                "project_id": project_id,
                "cwd": cwd,
                "workspace_id": ws_id,
            });
            let _ = event_tx.send(build_event("project_cwd_changed", &payload, ws_id));
        }
    }

    // Fire cwd_changed asynchronously. This handler is invoked from inside an
    // addon command round-trip (e.g. the explorer addon's `save_state` mutation
    // calls ctx.set_cwd), and fire_app_event sends `on_app_event` back to every
    // addon over the SAME host→addon JsonClients. Awaiting it here deadlocks:
    // the addon that issued the request cannot answer `cwd_changed` until its
    // command completes, which cannot complete until this response is written.
    //
    // The event carries the project's *resolved* working directory — the manual
    // `cwd` when present, otherwise the freshly-recorded `temp_cwd` — so addons
    // (e.g. the status-bar current_dir item or git status) keep showing the
    // project's directory instead of being hijacked by a pane that navigated
    // elsewhere. Pane-level navigation only drives the displayed directory when
    // no manual cwd is set.
    let addon_manager = addon_manager.clone();
    let resolved_cwd = if project_id > 0 {
        match project.as_ref() {
            Some(p) => {
                // The workspace base only matters when the project itself has
                // no directory, so avoid that query in the common case.
                let needs_workspace_base = p.cwd.as_deref().is_none_or(str::is_empty)
                    && p.temp_cwd.as_deref().is_none_or(str::is_empty)
                    && p.base_directory.as_deref().is_none_or(str::is_empty);
                let workspace_base = if needs_workspace_base {
                    db.get_workspace(p.workspace_id)
                        .await
                        .ok()
                        .flatten()
                        .and_then(|w| w.base_directory)
                } else {
                    None
                };
                resolve_cwd_from_project(p, workspace_base.as_deref()).unwrap_or_default()
            }
            None => resolve_project_cwd(db, project_id)
                .await
                .unwrap_or_default(),
        }
    } else {
        cwd.to_string()
    };
    let payload = serde_json::json!({
        "pane_id": pane_id,
        "cwd": resolved_cwd,
        "workspace_id": ws_id,
        "project_id": project_id,
    });
    tokio::spawn(async move {
        addon_manager.fire_app_event("cwd_changed", &payload).await;
    });

    Ok(serde_json::Value::Null)
}

async fn handle_set_addon_data(
    db: &Database,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let addon_id = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let pane_id = params
        .get("pane_id")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);
    let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("data");
    let data_b64 = params.get("data").and_then(|v| v.as_str()).unwrap_or("");

    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD
        .decode(data_b64)
        .map_err(|e| e.to_string())?;

    // Delete old data and insert new (replace semantics)
    let mut tx = db.pool().begin().await.map_err(|e| e.to_string())?;
    if let Some(pid) = pane_id {
        sqlx::query("DELETE FROM addon_data WHERE addon_id = ?1 AND pane_id = ?2 AND key = ?3")
            .bind(addon_id)
            .bind(pid)
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query(
            "INSERT INTO addon_data (addon_id, pane_id, key, data) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(addon_id)
        .bind(pid)
        .bind(key)
        .bind(&data)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    } else {
        sqlx::query("DELETE FROM addon_data WHERE addon_id = ?1 AND pane_id IS NULL AND key = ?2")
            .bind(addon_id)
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query(
            "INSERT INTO addon_data (addon_id, pane_id, key, data) VALUES (?1, NULL, ?2, ?3)",
        )
        .bind(addon_id)
        .bind(key)
        .bind(&data)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }
    tx.commit().await.map_err(|e| e.to_string())?;

    Ok(serde_json::Value::Null)
}

/// Close a pane on behalf of an addon (e.g. a terminal pane closing itself
/// when its shell exits). Runs the same close engine as the HTTP layout API:
/// the pane is removed from the layout, its addon session is torn down, and
/// clients receive the new layout snapshot. No-op when the pane is already
/// gone (a concurrent user close won the race).
async fn handle_close_pane(
    ctx: &std::sync::Arc<AppContext>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let addon_id = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let pane_id = params.get("pane_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
    if pane_id <= 0 || addon_id.is_empty() {
        return Err("addon_id and pane_id are required".to_string());
    }

    let Some(pane) = ctx.db.get_pane(pane_id).await.map_err(|e| e.to_string())? else {
        // Already closed — nothing left to do.
        return Ok(serde_json::Value::Null);
    };

    // Only the addon that owns the pane's kind may close it (e.g. the
    // terminal addon closing its own panes). Mirrors the ownership check in
    // `set_pane_collection`.
    let entry = ctx
        .addon_manager
        .entry_for_id(addon_id)
        .map_err(|e| e.to_string())?;
    let pane_entry = ctx
        .addon_manager
        .entry_for_pane(&pane.kind)
        .map_err(|e| e.to_string())?;
    if pane_entry.manifest.id != entry.manifest.id {
        return Err(format!(
            "addon '{}' cannot close pane {} of kind '{}'",
            addon_id, pane_id, pane.kind
        ));
    }

    crate::api::layout::close_pane_engine(ctx, pane_id, "shell-exit")
        .await
        .map_err(|e| e.error.to_string())?;
    Ok(serde_json::Value::Null)
}

async fn handle_notify(
    db: &Database,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    params: &serde_json::Value,
    only_if_unfocused: bool,
) -> Result<serde_json::Value, String> {
    let title = params.get("title").and_then(|v| v.as_str()).unwrap_or("");
    let body = params.get("body").and_then(|v| v.as_str()).unwrap_or("");
    let level = params
        .get("level")
        .and_then(|v| v.as_str())
        .unwrap_or("info");
    let silent = params
        .get("silent")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let pane_id = params
        .get("pane_id")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);

    // Addons can request focus-aware delivery without needing to know how the
    // host stores layouts. Existing notifications retain their prior behavior.
    if only_if_unfocused {
        let Some(pane_id) = pane_id else {
            return Ok(serde_json::json!({ "delivered": false }));
        };
        let Some(pane) = db.get_pane(pane_id).await.map_err(|e| e.to_string())? else {
            return Ok(serde_json::json!({ "delivered": false }));
        };
        let focused = db
            .get_tab(pane.tab_id)
            .await
            .map_err(|e| e.to_string())?
            .is_some_and(|tab| tab.focused_pane_id == Some(pane_id));
        if focused {
            return Ok(serde_json::json!({ "delivered": false }));
        }
    }

    // Auto-generate a pane:open action when the notification is tied to a pane
    // but no explicit action was provided by the caller.
    // This makes the notification clickable so it opens the related pane.
    let action = params.get("action").map(|v| v.to_string()).or_else(|| {
        pane_id.map(|pid| {
            serde_json::json!({
                "type": "pane:open",
                "pane_id": pid,
            })
            .to_string()
        })
    });

    let notif = db
        .push_notification(
            title,
            body,
            level,
            "",
            "global",
            None,
            None,
            silent,
            action.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())?;

    // Broadcast notification_pushed event so the frontend gets it in real-time
    let event_payload = serde_json::json!({
        "notification_id": notif.id,
        "title": title,
        "body": body,
        "level": level,
        "pane_id": pane_id,
    });
    let _ = event_tx.send(crate::types::Event {
        event_type: "notification_pushed".to_string(),
        payload: event_payload.to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
        workspace_id: None,
    });

    Ok(serde_json::json!({ "id": notif.id, "delivered": true }))
}

async fn handle_update_action(
    addon_manager: &AddonManager,
    event_tx: &tokio::sync::broadcast::Sender<crate::types::Event>,
    last_broadcast: &std::sync::Arc<Mutex<HashMap<String, String>>>,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let addon_id = params
        .get("addon_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let action_id = params
        .get("action_id")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let workspace_id = params
        .get("workspace_id")
        .and_then(|v| v.as_i64())
        .unwrap_or(0) as i32;
    let data = params
        .get("data")
        .cloned()
        .unwrap_or(serde_json::Value::Null);

    // Addons are spawned with ADDON_ID = manifest short key (e.g. "base"),
    // so `set_action` broadcasts arrive with the short key. The frontend matches
    // action updates against the positions table, which stores the canonical
    // manifest id (e.g. "sh.zem.base"). Resolve the canonical id here so the
    // broadcast payload matches what the frontend filters on.
    let canonical_id = addon_manager
        .entry_for_id(&addon_id)
        .map(|e| e.manifest.id.clone())
        .unwrap_or_else(|_| addon_id.to_string());

    // Extract view from data
    let view: Vec<crate::addon_manager::StatusElement> = data
        .get("view")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|e| {
                    Some(crate::addon_manager::StatusElement {
                        element_type: e
                            .get("type")
                            .and_then(|v| v.as_str())
                            .unwrap_or("text")
                            .to_string(),
                        value: e
                            .get("value")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        color: e
                            .get("color")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        data: e.get("data").cloned(),
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let options_json = data
        .get("options_json")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let action = data.get("action").cloned();

    // Build broadcast payload (before moving view)
    let view_json: Vec<serde_json::Value> = view
        .iter()
        .map(|e| {
            serde_json::json!({
                "type": e.element_type,
                "value": e.value,
                "color": e.color,
                "data": e.data,
            })
        })
        .collect();

    addon_manager
        .update_action(
            &canonical_id,
            action_id,
            workspace_id,
            view,
            &options_json,
            action.as_ref(),
        )
        .await
        .map_err(|e| e.to_string())?;

    let payload_str = serde_json::json!({
        "addon_id": canonical_id,
        "action_id": action_id,
        "workspace_id": workspace_id,
        "view": view_json,
        "action": action,
    })
    .to_string();

    // Scoped dedup key: include workspace_id so different workspaces don't suppress each other
    let dedup_key = format!("{}:{}:{}", addon_id, action_id, workspace_id);
    {
        let mut last = last_broadcast.lock().map_err(|e| e.to_string())?;
        if last.get(&dedup_key) == Some(&payload_str) {
            return Ok(serde_json::Value::Null);
        }
        last.insert(dedup_key, payload_str.clone());
    }
    // Scope broadcast: global actions (workspace_id 0) go to all clients;
    // workspace-scoped actions go only to clients viewing that workspace.
    let ws_scope = if workspace_id == 0 {
        None
    } else {
        Some(workspace_id)
    };
    let _ = event_tx.send(crate::types::Event {
        event_type: "addon_action_updated".to_string(),
        payload: payload_str,
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
        workspace_id: ws_scope,
    });

    Ok(serde_json::Value::Null)
}

async fn handle_validate_path_access(
    db: &Database,
    data_dir: &Path,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
    let user_uuid = params
        .get("user_uuid")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    if path.is_empty() {
        return Err("path is required".to_string());
    }
    if user_uuid.is_empty() {
        return Err("user_uuid is required".to_string());
    }

    // Admins have unrestricted access
    let user = db.get_user(user_uuid).await.map_err(|e| e.to_string())?;

    if let Some(user) = user {
        if user.role == UserRole::Admin {
            return Ok(serde_json::Value::Null);
        }
    } else {
        return Err("user not found".to_string());
    }

    // Non-admin: path must be within data_dir
    let canonical = std::fs::canonicalize(path).map_err(|e| e.to_string())?;
    let canonical_data = std::fs::canonicalize(data_dir).map_err(|e| e.to_string())?;

    if canonical.starts_with(&canonical_data) {
        Ok(serde_json::Value::Null)
    } else {
        Err("access denied: path is outside data directory".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::UserRole;

    /// Open a fresh temp database with migrations applied.
    async fn test_db() -> (Database, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "zem-test-handle-set-cwd-{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = crate::db::open_database(&path)
            .await
            .expect("open test database");
        (db, path)
    }

    /// Create a workspace, a project (with optional manual cwd), the project's
    /// auto-created tab, and a terminal pane. Returns
    /// `(workspace_id, project_id, pane_id)`.
    async fn fixture(db: &Database, manual_cwd: Option<&str>) -> (i32, i32, i32) {
        let user = db
            .add_user("test-user", UserRole::Admin)
            .await
            .expect("add user");
        let ws = db
            .create_workspace("test-ws", &user.uuid, None)
            .await
            .expect("create workspace");
        let mut project = crate::Project::new("test-project".to_string(), ws.id);
        project.cwd = manual_cwd.map(|s| s.to_string());
        let project = db.upsert_project(&project).await.expect("upsert project");
        let tab = db
            .list_tabs(project.id)
            .await
            .expect("list tabs")
            .into_iter()
            .next()
            .expect("auto-created tab");
        let pane = db
            .upsert_pane(&crate::Pane::new(
                tab.id,
                "terminal".to_string(),
                "Terminal".to_string(),
            ))
            .await
            .expect("upsert pane");
        (ws.id, project.id, pane.id)
    }

    fn remove_db_files(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }

    /// When the project has a manual cwd, a pane navigating elsewhere must NOT
    /// hijack the `cwd_changed` event: it carries the resolved project
    /// directory (the manual cwd), and no `project_cwd_changed` fires.
    #[tokio::test]
    async fn cwd_changed_carries_manual_cwd_when_set() {
        let (db, path) = test_db().await;
        let (ws_id, project_id, pane_id) = fixture(&db, Some("/Users/apple/code/zem")).await;

        let (event_tx, mut event_rx) = tokio::sync::broadcast::channel(16);
        let addon_manager = std::sync::Arc::new(AddonManager::with_event_tap(event_tx.clone()));

        let nav_cwd = "/Users/apple/code/aether-tray";
        handle_set_cwd(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "cwd": nav_cwd }),
        )
        .await
        .expect("set_cwd succeeds");

        // The pane's own cwd and the project's temp_cwd are still recorded.
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.cwd.as_deref(), Some(nav_cwd));
        let project = db
            .get_project(project_id)
            .await
            .expect("get project")
            .expect("project exists");
        assert_eq!(project.temp_cwd.as_deref(), Some(nav_cwd));

        // The addon-facing cwd_changed event must carry the *resolved* project
        // directory — the manual cwd — not the pane's navigation target.
        let event = tokio::time::timeout(std::time::Duration::from_secs(2), event_rx.recv())
            .await
            .expect("timed out waiting for cwd_changed")
            .expect("broadcast closed");
        assert_eq!(event.event_type, "cwd_changed");
        let payload: serde_json::Value =
            serde_json::from_str(&event.payload).expect("parse payload");
        assert_eq!(payload["cwd"].as_str(), Some("/Users/apple/code/zem"));
        assert_eq!(payload["workspace_id"].as_i64(), Some(ws_id as i64));

        // With a manual cwd set the project's resolved directory did not
        // change, so no project_cwd_changed event fires for web clients.
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(200), event_rx.recv())
                .await
                .is_err(),
            "no further events expected when a manual cwd is set"
        );

        remove_db_files(&path);
    }

    /// The temp name/icon set by an addon lands in the DB, is exposed as the
    /// pane's resolved display name (the user-set manual name wins when set),
    /// and clears when an empty value is sent.
    #[tokio::test]
    async fn set_temp_name_icon_drives_resolved_display() {
        let (db, path) = test_db().await;
        let (_ws_id, _project_id, pane_id) = fixture(&db, None).await;

        // The fixture creates the pane with a manual name ("Terminal"); clear
        // it so the temp name drives the resolved display name.
        let mut named = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        named.name = String::new();
        db.upsert_pane(&named).await.expect("clear manual name");

        let (event_tx, mut event_rx) = tokio::sync::broadcast::channel(16);
        let addon_manager = std::sync::Arc::new(AddonManager::empty());

        handle_set_temp_name(
            &db,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "name": "prod-server" }),
        )
        .await
        .expect("set_temp_name succeeds");
        handle_set_temp_icon(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "icon": "nerd:server" }),
        )
        .await
        .expect("set_temp_icon succeeds");

        // Without a manual name/icon, the temp values are the resolved ones.
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.temp_name.as_deref(), Some("prod-server"));
        assert_eq!(pane.temp_icon.as_deref(), Some("nerd:server"));
        assert_eq!(pane.resolved_name.as_deref(), Some("prod-server"));
        assert_eq!(pane.resolved_icon.as_deref(), Some("nerd:server"));

        // Both handlers broadcast pane_updated so clients re-fetch.
        let mut saw_updates = 0;
        while let Ok(event) =
            tokio::time::timeout(std::time::Duration::from_secs(2), event_rx.recv())
                .await
                .expect("timed out waiting for pane_updated")
        {
            assert_eq!(event.event_type, "pane_updated");
            saw_updates += 1;
            if saw_updates >= 2 {
                break;
            }
        }
        assert_eq!(saw_updates, 2);

        // A user-set manual name wins over the temp name.
        let mut manual = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        manual.name = "My Pane".to_string();
        db.upsert_pane(&manual).await.expect("upsert pane");
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.resolved_name.as_deref(), Some("My Pane"));
        assert_eq!(pane.resolved_icon.as_deref(), Some("nerd:server"));

        // An empty value clears the temp name, restoring the fallback chain.
        handle_set_temp_name(
            &db,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "name": "" }),
        )
        .await
        .expect("clear temp_name succeeds");
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.temp_name, None);
        assert_eq!(pane.resolved_name.as_deref(), Some("My Pane"));

        remove_db_files(&path);
    }

    /// A temp icon must beat the kind's *default* icon (auto-applied into the
    /// manual `icon` column at creation) but never a genuinely user-chosen
    /// icon; clearing the temp icon restores the default.
    #[tokio::test]
    async fn temp_icon_wins_over_kind_default_but_not_user_icon() {
        let (db, path) = test_db().await;
        let (_ws_id, _project_id, pane_id) = fixture(&db, None).await;

        // Simulate the auto-applied default: create_pane stores the addon's
        // declared default icon in the user-facing `icon` column.
        let mut pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        pane.icon = Some("nerd:terminal".to_string());
        db.upsert_pane(&pane).await.expect("apply default icon");

        let (event_tx, _event_rx) = tokio::sync::broadcast::channel(16);
        let addon_manager =
            std::sync::Arc::new(AddonManager::with_default_icon("terminal", "nerd:terminal"));

        // Setting a temp icon clears the default-only manual icon so the temp
        // icon wins the resolved display.
        handle_set_temp_icon(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "icon": "agent:claude" }),
        )
        .await
        .expect("set_temp_icon succeeds");
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.icon, None, "default-only manual icon must be cleared");
        assert_eq!(pane.resolved_icon.as_deref(), Some("agent:claude"));

        // Clearing the temp icon restores the kind's default icon.
        handle_set_temp_icon(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "icon": "" }),
        )
        .await
        .expect("clear temp_icon succeeds");
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.temp_icon, None);
        assert_eq!(pane.icon.as_deref(), Some("nerd:terminal"));
        assert_eq!(pane.resolved_icon.as_deref(), Some("nerd:terminal"));

        // A genuinely user-chosen icon is never touched by the temp icon.
        let mut pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        pane.icon = Some("emoji:🚀".to_string());
        db.upsert_pane(&pane).await.expect("set user icon");
        handle_set_temp_icon(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "icon": "agent:pi" }),
        )
        .await
        .expect("set_temp_icon succeeds");
        let pane = db
            .get_pane(pane_id)
            .await
            .expect("get pane")
            .expect("pane exists");
        assert_eq!(pane.icon.as_deref(), Some("emoji:🚀"));
        assert_eq!(pane.resolved_icon.as_deref(), Some("emoji:🚀"));

        remove_db_files(&path);
    }

    /// Without a manual cwd, pane navigation IS the resolved directory:
    /// `cwd_changed` carries the navigation target and `project_cwd_changed`
    /// notifies web clients of the auto directory change.
    #[tokio::test]
    async fn cwd_changed_carries_navigation_cwd_without_manual_cwd() {
        let (db, path) = test_db().await;
        let (ws_id, project_id, pane_id) = fixture(&db, None).await;

        let (event_tx, mut event_rx) = tokio::sync::broadcast::channel(16);
        let addon_manager = std::sync::Arc::new(AddonManager::with_event_tap(event_tx.clone()));

        let nav_cwd = "/Users/apple/code/aether-tray";
        handle_set_cwd(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "cwd": nav_cwd }),
        )
        .await
        .expect("set_cwd succeeds");

        let mut saw_cwd_changed = false;
        let mut saw_project_cwd_changed = false;
        for _ in 0..2 {
            let event = tokio::time::timeout(std::time::Duration::from_secs(2), event_rx.recv())
                .await
                .expect("timed out waiting for events")
                .expect("broadcast closed");
            let payload: serde_json::Value =
                serde_json::from_str(&event.payload).expect("parse payload");
            match event.event_type.as_str() {
                "cwd_changed" => {
                    saw_cwd_changed = true;
                    assert_eq!(payload["cwd"].as_str(), Some(nav_cwd));
                    assert_eq!(payload["workspace_id"].as_i64(), Some(ws_id as i64));
                }
                "project_cwd_changed" => {
                    saw_project_cwd_changed = true;
                    assert_eq!(payload["project_id"].as_i64(), Some(project_id as i64));
                    assert_eq!(payload["cwd"].as_str(), Some(nav_cwd));
                }
                other => panic!("unexpected event type: {other}"),
            }
        }
        assert!(saw_cwd_changed, "expected a cwd_changed event");
        assert!(
            saw_project_cwd_changed,
            "expected a project_cwd_changed event"
        );

        remove_db_files(&path);
    }

    /// Repeating a navigation the pane already sits in is a no-op: no DB writes
    /// and no `cwd_changed` / `project_cwd_changed` fan-out to addons and web
    /// clients.
    #[tokio::test]
    async fn repeated_set_cwd_is_a_no_op() {
        let (db, path) = test_db().await;
        let (_ws_id, _project_id, pane_id) = fixture(&db, None).await;

        let (event_tx, mut event_rx) = tokio::sync::broadcast::channel(16);
        let addon_manager = std::sync::Arc::new(AddonManager::with_event_tap(event_tx.clone()));

        let nav_cwd = "/Users/apple/code/aether-tray";
        handle_set_cwd(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "cwd": nav_cwd }),
        )
        .await
        .expect("first set_cwd succeeds");

        // Drain the first navigation's `project_cwd_changed` + `cwd_changed`.
        for _ in 0..2 {
            tokio::time::timeout(std::time::Duration::from_secs(2), event_rx.recv())
                .await
                .expect("timed out waiting for first-navigation events")
                .expect("broadcast closed");
        }

        handle_set_cwd(
            &db,
            &addon_manager,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "cwd": nav_cwd }),
        )
        .await
        .expect("repeated set_cwd succeeds");

        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(200), event_rx.recv())
                .await
                .is_err(),
            "a no-op navigation must not fan out cwd events"
        );

        remove_db_files(&path);
    }

    /// Repeating an empty cwd is also dropped: empties never touch the
    /// project's temp cwd and the pane already sits there.
    #[tokio::test]
    async fn repeated_empty_set_cwd_is_a_no_op() {
        let (db, path) = test_db().await;
        let (_ws_id, _project_id, pane_id) = fixture(&db, None).await;

        let (event_tx, mut event_rx) = tokio::sync::broadcast::channel(16);
        let addon_manager = std::sync::Arc::new(AddonManager::with_event_tap(event_tx.clone()));

        for _ in 0..2 {
            handle_set_cwd(
                &db,
                &addon_manager,
                &event_tx,
                &serde_json::json!({ "pane_id": pane_id, "cwd": "" }),
            )
            .await
            .expect("set_cwd succeeds");
        }

        // Both calls are no-ops: the fixture pane already has no cwd.
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(200), event_rx.recv())
                .await
                .is_err(),
            "empty cwd no-ops must not fan out cwd events"
        );

        remove_db_files(&path);
    }

    #[tokio::test]
    async fn completion_becomes_done_only_when_unfocused() {
        let (db, path) = test_db().await;
        let (_workspace_id, _project_id, pane_id) = fixture(&db, None).await;
        let tab_id = db.get_pane(pane_id).await.unwrap().unwrap().tab_id;
        let second = db
            .upsert_pane(&crate::Pane::new(
                tab_id,
                "terminal".to_string(),
                "Second".to_string(),
            ))
            .await
            .unwrap();

        let (event_tx, _event_rx) = tokio::sync::broadcast::channel(16);
        db.set_focused_pane(tab_id, Some(second.id)).await.unwrap();
        db.set_pane_status(pane_id, "running").await.unwrap();
        handle_set_status(
            &db,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "status": "idle" }),
        )
        .await
        .unwrap();
        assert_eq!(
            db.get_pane(pane_id).await.unwrap().unwrap().status,
            crate::PaneStatus::Done
        );

        db.set_focused_pane(tab_id, Some(pane_id)).await.unwrap();
        assert!(db.clear_pane_done_status(pane_id).await.unwrap());
        assert_eq!(
            db.get_pane(pane_id).await.unwrap().unwrap().status,
            crate::PaneStatus::Idle
        );

        db.set_focused_pane(tab_id, Some(pane_id)).await.unwrap();
        db.set_pane_status(pane_id, "working").await.unwrap();
        handle_set_status(
            &db,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "status": "idle" }),
        )
        .await
        .unwrap();
        assert_eq!(
            db.get_pane(pane_id).await.unwrap().unwrap().status,
            crate::PaneStatus::Idle
        );

        remove_db_files(&path);
    }

    /// A failed command leaves the pane in `error`; the next command's
    /// success reports `idle`, which must clear the error instead of leaving
    /// it pinned (the `done` machinery only applies to running/working).
    #[tokio::test]
    async fn error_clears_to_idle_on_next_idle_write() {
        let (db, path) = test_db().await;
        let (_ws_id, _project_id, pane_id) = fixture(&db, None).await;

        let (event_tx, _event_rx) = tokio::sync::broadcast::channel(16);

        db.set_pane_status(pane_id, "error").await.unwrap();
        handle_set_status(
            &db,
            &event_tx,
            &serde_json::json!({ "pane_id": pane_id, "status": "idle" }),
        )
        .await
        .unwrap();
        assert_eq!(
            db.get_pane(pane_id).await.unwrap().unwrap().status,
            crate::PaneStatus::Idle
        );

        remove_db_files(&path);
    }
}
