use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::{routing::get, Router};
use futures_util::{SinkExt, StreamExt};
use std::sync::Arc;
use tokio::sync::mpsc;

use super::context::AppContext;
use super::middleware::AuthUser;
use super::token::WsToken;

/// Outbound message for the pane WebSocket. Binary carries raw terminal output;
/// Text carries JSON control messages (error, exit).
enum WsSend {
    Binary(Vec<u8>),
    Text(String),
}

pub fn router() -> Router<()> {
    Router::new()
        .route("/events", get(ws_events))
        .route("/panes/{id}/stream", get(ws_pane_stream))
        .route("/tasks/{id}/stream", get(ws_task_stream))
}

async fn ws_events(
    ws: WebSocketUpgrade,
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    token: axum::extract::Extension<WsToken>,
) -> Result<Response, StatusCode> {
    let user_id = auth.uuid;
    let ws_id = token.workspace_id;

    Ok(ws.on_upgrade(move |socket| handle_events(socket, ctx, ws_id, Some(user_id))))
}

async fn handle_events(
    socket: WebSocket,
    ctx: Arc<AppContext>,
    workspace_id: Option<i32>,
    user_id: Option<String>,
) {
    let mut rx = ctx.event_tx.subscribe();
    let (mut sender, mut receiver) = socket.split();

    // Register presence for this user in the workspace and notify everyone (incl. self).
    if let (Some(ws_id), Some(uid)) = (workspace_id, user_id.clone()) {
        let username = ctx
            .db
            .get_user(&uid)
            .await
            .ok()
            .flatten()
            .map(|u| u.username)
            .unwrap_or_else(|| uid.clone());
        tracing::info!(
            workspace_id = ws_id,
            user = %username,
            "user connected"
        );
        let role = ctx
            .db
            .get_user_workspace_role(ws_id, &uid)
            .await
            .ok()
            .flatten()
            .map(|r| r.as_str().to_string())
            .unwrap_or_else(|| "viewer".to_string());
        let users = ctx.presence.register(ws_id, uid, username, role).await;
        let payload = serde_json::json!({ "workspace_id": ws_id, "users": users });
        ctx.broadcast_event("presence_changed", &payload, Some(ws_id));

        // Start file watching when the first user connects to this workspace.
        if users.len() == 1 {
            if let Ok(Some(ws)) = ctx.db.get_workspace(ws_id).await {
                if let Some(project_id) = ws.focused_project_id {
                    if let Some(cwd) =
                        super::helpers::resolve_project_cwd(&ctx.db, project_id).await
                    {
                        ctx.file_watcher.ensure_watching(ws_id, &cwd).await;
                    }
                }
            }
        }

        // Re-sync addon statuses on every connect: fire `cwd_changed` for the
        // focused project so version-control (and friends) re-run their status
        // after a page refresh, even when no file events fired in between
        // (e.g. git operations that only touched `.git/`).
        if let Ok(Some(ws)) = ctx.db.get_workspace(ws_id).await {
            if let Some(project_id) = ws.focused_project_id {
                let cwd = super::helpers::resolve_project_cwd(&ctx.db, project_id)
                    .await
                    .unwrap_or_default();
                ctx.addon_manager
                    .fire_app_event(
                        "cwd_changed",
                        &serde_json::json!({
                            "pane_id": 0,
                            "cwd": cwd,
                            "workspace_id": ws_id,
                            "project_id": project_id,
                        }),
                    )
                    .await;
            }
        }
    }

    let send_task = tokio::spawn(async move {
        while let Ok(event) = rx.recv().await {
            if let Some(ws_id) = workspace_id {
                match event.workspace_id {
                    Some(id) if id == ws_id => {}
                    None => {} // Allow events without workspace_id (like addon_action_updated)
                    _ => continue,
                }
            }

            if event.event_type == "workspace_deleted" {
                if let Some(ws_id) = workspace_id {
                    if event.workspace_id == Some(ws_id) {
                        tracing::info!("workspace {} deleted, closing WebSocket", ws_id);
                        let _ = sender.send(Message::Close(None)).await;
                        break;
                    }
                }
            }

            let ws_event = super::api_types::WsEvent {
                event_type: event.event_type,
                payload: event.payload,
                timestamp: event.timestamp,
                workspace_id: event.workspace_id,
            };
            match serde_json::to_string(&ws_event) {
                Ok(json) => {
                    if sender.send(Message::Text(json.into())).await.is_err() {
                        break;
                    }
                }
                Err(e) => tracing::warn!("Failed to serialize event: {}", e),
            }
        }
    });

    let recv_task = tokio::spawn(async move { while let Some(Ok(_)) = receiver.next().await {} });

    tokio::select! {
        _ = send_task => {},
        _ = recv_task => {},
    }

    if let Some(ws_id) = workspace_id {
        if let Some(uid) = user_id {
            tracing::info!(workspace_id = ws_id, user_id = %uid, "user disconnected");
            let users = ctx.presence.unregister(ws_id, &uid).await;
            let payload = serde_json::json!({ "workspace_id": ws_id, "users": users });
            ctx.broadcast_event("presence_changed", &payload, Some(ws_id));

            // Stop file watching when the last user disconnects from this workspace.
            if users.is_empty() {
                ctx.file_watcher.stop_watching(ws_id).await;
            }
        }
        let _ = ctx.db.update_last_active(ws_id).await;
    }
}

async fn ws_pane_stream(
    ws: WebSocketUpgrade,
    Path(pane_id): Path<i32>,
    Extension(ctx): Extension<Arc<AppContext>>,
    _auth: AuthUser,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_pane_stream(socket, pane_id, ctx))
}

async fn handle_pane_stream(socket: WebSocket, pane_id: i32, ctx: Arc<AppContext>) {
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::channel::<WsSend>(256);

    // Wait for init message
    let init_msg = match receiver.next().await {
        Some(Ok(Message::Text(data))) => {
            serde_json::from_str::<super::api_types::WsPaneInput>(&data).ok()
        }
        _ => None,
    };

    let init = match init_msg {
        Some(msg) if msg.kind == "init" => msg,
        _ => {
            let msg = serde_json::to_string(&super::api_types::WsPaneOutput {
                pane_id,
                data: b"error: expected init message".to_vec(),
                kind: "error".to_string(),
            })
            .unwrap_or_default();
            let _ = sender.send(Message::Text(msg.into())).await;
            return;
        }
    };

    if ctx.addon_manager.stream_manager().has_stream(pane_id).await {
        tracing::info!(
            "pane {} already has active client(s); attaching new client",
            pane_id
        );
    }

    // Look up pane info
    let (pane_kind, tab_id, project_id, extra) = {
        let pane = match ctx.db.get_pane(pane_id).await {
            Ok(Some(p)) => p,
            _ => {
                let msg = serde_json::to_string(&super::api_types::WsPaneOutput {
                    pane_id,
                    data: b"error: pane not found".to_vec(),
                    kind: "error".to_string(),
                })
                .unwrap_or_default();
                let _ = sender.send(Message::Text(msg.into())).await;
                return;
            }
        };
        let tab = match ctx.db.get_tab(pane.tab_id).await {
            Ok(Some(t)) => t,
            _ => {
                let msg = serde_json::to_string(&super::api_types::WsPaneOutput {
                    pane_id,
                    data: b"error: tab not found".to_vec(),
                    kind: "error".to_string(),
                })
                .unwrap_or_default();
                let _ = sender.send(Message::Text(msg.into())).await;
                return;
            }
        };
        (
            pane.kind,
            pane.tab_id,
            tab.project_id,
            pane.extra.to_string(),
        )
    };

    // Parse the init payload to extract cwd and initial terminal grid size.
    let init_payload =
        serde_json::from_slice::<serde_json::Value>(&init.data).unwrap_or_default();

    // Resolve the working directory from the project (pane → tab → project),
    // falling back to the frontend-supplied CWD for legacy panes.
    let cwd = super::helpers::resolve_pane_cwd(&ctx.db, pane_id)
        .await
        .or_else(|| {
            init_payload
                .get("cwd")
                .and_then(|c| c.as_str())
                .map(|s| s.to_string())
        });

    // Inject the initial terminal grid size into the pane extra so the
    // terminal addon creates the PTY at the correct size before the child
    // process starts. Prevents TUI apps from seeing a stale 80x24 size.
    let mut extra_obj: serde_json::Value =
        serde_json::from_str(&extra).unwrap_or(serde_json::json!({}));
    if let Some(cols) = init_payload.get("cols").and_then(|v| v.as_u64()) {
        extra_obj["init_cols"] = serde_json::json!(cols);
    }
    if let Some(rows) = init_payload.get("rows").and_then(|v| v.as_u64()) {
        extra_obj["init_rows"] = serde_json::json!(rows);
    }
    let extra = extra_obj.to_string();

    tracing::info!(
        "pane {} reconnect: using cwd={:?}, extra={}",
        pane_id,
        cwd,
        extra
    );
    let (extra_out, collection) = match ctx
        .addon_manager
        .on_create(
            pane_id,
            tab_id,
            project_id,
            cwd.as_deref(),
            &extra,
            &pane_kind,
        )
        .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("on_create failed for pane {}: {}", pane_id, e);
            return;
        }
    };

    if !extra_out.is_empty() || collection.is_some() {
        if let Ok(Some(mut pane)) = ctx.db.get_pane(pane_id).await {
            if !extra_out.is_empty() {
                pane.extra = serde_json::from_str(&extra_out).unwrap_or(pane.extra);
            }
            // Persist the addon-declared default collection so collection
            // resolution can map it to its registered addon-managed row.
            if let Some(c) = collection {
                pane.collection = Some(c);
            }
            pane.updated_at = crate::util::time::now_rfc3339();
            let _ = ctx.db.upsert_pane(&pane).await;
        }
    }

    // Subscribe to addon output
    let (mut output_rx, stream_id) = match ctx.addon_manager.init_stream(&pane_kind, pane_id).await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("init_stream failed for pane {}: {}", pane_id, e);
            return;
        }
    };

    let addon_mgr = ctx.addon_manager.clone();
    let pane_kind_clone = pane_kind.clone();

    // Output relay: addon output -> WebSocket
    let tx_clone = tx.clone();
    let output_relay = tokio::spawn(async move {
        while let Some(output_event) = output_rx.recv().await {
            match output_event {
                crate::PaneOutputEvent::Data(data) => {
                    // Send raw terminal output as binary WebSocket frame —
                    // avoids the 3-5x JSON-array serialization overhead that
                    // was the primary cause of PTY latency.
                    if tx_clone.send(WsSend::Binary(data)).await.is_err() {
                        break;
                    }
                }
                crate::PaneOutputEvent::Exit(data) => {
                    let msg = super::api_types::WsPaneOutput {
                        pane_id,
                        data,
                        kind: "exit".to_string(),
                    };
                    if let Ok(json) = serde_json::to_string(&msg) {
                        let _ = tx_clone.send(WsSend::Text(json)).await;
                    }
                    break;
                }
            }
        }
    });

    let explicitly_closed = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));

    // Clone for input_reader closure
    let input_reader_addon_mgr = addon_mgr.clone();
    let input_reader_pane_kind = pane_kind_clone.clone();
    let closed_flag = explicitly_closed.clone();
    let input_reader_stream_mgr = ctx.addon_manager.stream_manager().clone();
    let input_reader_stream_id = stream_id;

    // Input reader: WebSocket -> addon
    let input_reader = tokio::spawn(async move {
        while let Some(Ok(Message::Text(data))) = receiver.next().await {
            if let Ok(input) = serde_json::from_str::<super::api_types::WsPaneInput>(&data) {
                match input.kind.as_str() {
                    "input" => {
                        if let Err(e) = input_reader_addon_mgr
                            .write_input(&input_reader_pane_kind, pane_id, &input.data)
                            .await
                        {
                            tracing::warn!("write_input failed for pane {}: {}", pane_id, e);
                        }
                    }
                    "resize" => {
                        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&input.data) {
                            let cols = v.get("cols").and_then(|c| c.as_u64()).unwrap_or(80) as u16;
                            let rows = v.get("rows").and_then(|r| r.as_u64()).unwrap_or(24) as u16;
                            let width_px =
                                v.get("width_px").and_then(|w| w.as_u64()).unwrap_or(640) as u16;
                            let height_px =
                                v.get("height_px").and_then(|h| h.as_u64()).unwrap_or(384) as u16;
                            if let Some(size) = input_reader_stream_mgr
                                .record_resize(
                                    pane_id,
                                    input_reader_stream_id,
                                    cols,
                                    rows,
                                    width_px,
                                    height_px,
                                )
                                .await
                            {
                                let _ = input_reader_addon_mgr
                                    .on_resize(
                                        &input_reader_pane_kind,
                                        pane_id,
                                        size.cols,
                                        size.rows,
                                        size.width_px,
                                        size.height_px,
                                    )
                                    .await;
                            }
                        }
                    }
                    "close" => {
                        closed_flag.store(true, std::sync::atomic::Ordering::SeqCst);
                        let _ = input_reader_addon_mgr
                            .on_destroy(&input_reader_pane_kind, pane_id, "client")
                            .await;
                        break;
                    }
                    _ => {}
                }
            }
        }
    });

    // Forward messages from tx channel to WebSocket
    let ws_sender = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            let result = match msg {
                WsSend::Binary(data) => sender.send(Message::Binary(data.into())).await,
                WsSend::Text(data) => sender.send(Message::Text(data.into())).await,
            };
            if result.is_err() {
                break;
            }
        }
    });

    // Wait for either task to complete (WebSocket disconnect)
    tokio::select! {
        _ = output_relay => {},
        _ = input_reader => {},
        _ = ws_sender => {},
    }
}

async fn ws_task_stream(
    ws: WebSocketUpgrade,
    Path(run_id): Path<i32>,
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_task_stream(socket, run_id, ctx, auth.uuid))
}

async fn handle_task_stream(
    socket: WebSocket,
    _run_id: i32,
    ctx: Arc<AppContext>,
    authenticated_user_id: String,
) {
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::channel::<String>(128);

    // Wait for "run" init message
    let init_msg = match receiver.next().await {
        Some(Ok(Message::Text(data))) => {
            serde_json::from_str::<super::api_types::WsTaskInput>(&data).ok()
        }
        _ => None,
    };

    let init = match init_msg {
        Some(msg) if msg.kind == "run" => msg,
        _ => return,
    };

    let runner = ctx.task_runner.clone();
    let (output_tx, mut output_rx) = mpsc::channel(256);

    let db = ctx.db.clone();
    let task_name = init.task_name.clone();
    let task_name_cancel = init.task_name.clone();
    let user_id = authenticated_user_id;
    let project_id = init.project_id;
    let tx_clone = tx.clone();

    // Run task
    tokio::spawn(async move {
        match runner
            .run_task(&db, project_id, &task_name, &user_id, output_tx)
            .await
        {
            Ok(run) => {
                let msg = super::api_types::WsTaskOutput {
                    project_id,
                    task_name: task_name.clone(),
                    kind: "exit".to_string(),
                    data: serde_json::json!({
                        "exit_code": run.exit_code.unwrap_or(0),
                        "run_id": run.id,
                    })
                    .to_string()
                    .into_bytes(),
                };
                if let Ok(json) = serde_json::to_string(&msg) {
                    let _ = tx_clone.send(json).await;
                }
            }
            Err(e) => {
                let msg = super::api_types::WsTaskOutput {
                    project_id,
                    task_name,
                    kind: "error".to_string(),
                    data: e.to_string().into_bytes(),
                };
                if let Ok(json) = serde_json::to_string(&msg) {
                    let _ = tx_clone.send(json).await;
                }
            }
        }
    });

    // Output relay
    let task_name_clone = init.task_name.clone();
    let output_relay = tokio::spawn(async move {
        while let Some(line) = output_rx.recv().await {
            let msg = super::api_types::WsTaskOutput {
                project_id,
                task_name: task_name_clone.clone(),
                kind: "output".to_string(),
                data: line.into_bytes(),
            };
            if let Ok(json) = serde_json::to_string(&msg) {
                if tx.send(json).await.is_err() {
                    break;
                }
            }
        }
    });

    // Input reader (cancel)
    let cancel_ctx = ctx.clone();
    let cancel_task_name = init.task_name.clone();
    let cancel_project_id = init.project_id;
    let input_reader = tokio::spawn(async move {
        while let Some(Ok(Message::Text(data))) = receiver.next().await {
            if let Ok(input) = serde_json::from_str::<super::api_types::WsTaskInput>(&data) {
                if input.kind == "cancel" {
                    let _ = cancel_ctx
                        .task_runner
                        .cancel_task(cancel_project_id, &cancel_task_name)
                        .await;
                    break;
                }
            }
        }
    });

    // Forward to WebSocket
    let ws_sender = tokio::spawn(async move {
        while let Some(data) = rx.recv().await {
            if sender.send(Message::Text(data.into())).await.is_err() {
                break;
            }
        }
    });

    tokio::select! {
        _ = output_relay => {},
        _ = input_reader => {},
        _ = ws_sender => {},
    }

    // Cancel task when WebSocket disconnects
    let _ = ctx
        .task_runner
        .cancel_task(project_id, &task_name_cancel)
        .await;
}
