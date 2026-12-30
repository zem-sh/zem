use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::response::Response;
use axum::{routing::get, Router};
use futures_util::{SinkExt, StreamExt};
use std::sync::Arc;
use tokio::sync::mpsc;

use super::context::AppContext;
use super::guard::{role_has_permission, Permission};
use super::middleware::{spawn_stream_watchdog, AuthUser};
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
    token: WsToken,
) -> Result<Response, StatusCode> {
    // The events feed is not scoped to a resource, but the token still has to be
    // one that was minted as `events` — otherwise a pane token could be replayed
    // here to read every broadcast.
    if token.kind != "events" {
        tracing::warn!(user = %auth.username, kind = %token.kind, "wrong token kind for events stream");
        return Err(StatusCode::FORBIDDEN);
    }
    let user_id = auth.uuid.clone();

    Ok(ws.on_upgrade(move |socket| handle_events(socket, ctx, Some(user_id), auth)))
}

async fn handle_events(
    socket: WebSocket,
    ctx: Arc<AppContext>,
    user_id: Option<String>,
    auth: AuthUser,
) {
    let mut rx = ctx.event_tx.subscribe();
    let (mut sender, mut receiver) = socket.split();

    // Register presence for this user and notify everyone (incl. self).
    if let Some(uid) = user_id.clone() {
        let user = ctx.db.get_user(&uid).await.ok().flatten();
        let username = user
            .as_ref()
            .map(|u| u.username.clone())
            .unwrap_or_else(|| uid.clone());
        tracing::info!(user = %username, "user connected");
        let role = user
            .map(|u| u.role.as_str().to_string())
            .unwrap_or_else(|| "viewer".to_string());
        let users = ctx.presence.register(uid, username, role).await;
        let payload = serde_json::json!({ "users": users });
        ctx.broadcast_event("presence_changed", &payload);

        // Re-sync the focused session's working directory on every connect:
        // retarget the file watcher and fire `cwd_changed` so addons such as
        // version-control re-run their status after a page refresh, even when
        // no file events fired in between (e.g. git operations that only
        // touched `.git/`).
        if let Some(session_id) = ctx.get_focused_session_id().await {
            ctx.activate_session_cwd(session_id).await;
        }
    }

    let mut send_task = tokio::spawn(async move {
        while let Ok(event) = rx.recv().await {
            let ws_event = super::api_types::WsEvent {
                event_type: event.event_type,
                payload: event.payload,
                timestamp: event.timestamp,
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

    let mut recv_task =
        tokio::spawn(async move { while let Some(Ok(_)) = receiver.next().await {} });

    // An open feed outlives the request that opened it, so it re-checks the
    // identity it was opened with and closes when that identity is gone.
    let mut watchdog = spawn_stream_watchdog(ctx.db.clone(), &auth);
    let mut revoked = false;

    tokio::select! {
        _ = &mut send_task => {},
        _ = &mut recv_task => {},
        _ = &mut watchdog => { revoked = true; },
    }

    // The watchdog has done its job either way; leaving it ticking would leak a
    // task per stream.
    watchdog.abort();

    // Dropping a JoinHandle only detaches its task, and the socket halves live
    // inside these two — so on revocation they have to be aborted for the
    // connection to actually close. On an ordinary disconnect they are left to
    // finish, because the client may still have messages queued behind it.
    if revoked {
        send_task.abort();
        recv_task.abort();
    }

    if let Some(uid) = user_id {
        tracing::info!(user_id = %uid, "user disconnected");
        let users = ctx.presence.unregister(&uid).await;
        let payload = serde_json::json!({ "users": users });
        ctx.broadcast_event("presence_changed", &payload);

        // Stop file watching when the last user disconnects.
        if users.is_empty() {
            ctx.file_watcher.stop_watching().await;
        }
    }
}

async fn ws_pane_stream(
    ws: WebSocketUpgrade,
    Path(pane_id): Path<i32>,
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    token: WsToken,
) -> Result<Response, StatusCode> {
    // A pane stream carries raw terminal I/O — keystrokes in, screen out. The
    // token must have been minted for *this* pane, so one leaked token cannot be
    // pointed at another user's shell.
    if !token.for_resource("pane", pane_id) {
        tracing::warn!(
            user = %auth.username,
            requested = pane_id,
            minted_for = ?token.resource_id,
            "pane stream token does not match the pane"
        );
        return Err(StatusCode::FORBIDDEN);
    }

    // Typing into a pane is command execution as the server user, so the stream
    // is a write surface rather than a view of one: a caller who may only read
    // does not get to open it.
    if !role_has_permission(&auth.role, &Permission::Write) {
        tracing::warn!(
            user = %auth.username,
            pane = pane_id,
            "read-only caller refused a pane stream"
        );
        return Err(StatusCode::FORBIDDEN);
    }

    Ok(ws.on_upgrade(move |socket| handle_pane_stream(socket, pane_id, ctx, auth)))
}

/// Start the addon's pane session (a PTY for a terminal pane) and persist what
/// it reports back. Attaching to a pane whose session is already alive must not
/// come through here: the addon would start a second PTY on the same pane.
async fn create_addon_session(
    ctx: &AppContext,
    pane_id: i32,
    tab_id: i32,
    session_id: i32,
    pane_kind: &str,
    cwd: Option<&str>,
    extra: &str,
    init_payload: &serde_json::Value,
) -> Result<(), String> {
    // Inject the initial terminal grid size into the pane extra so the
    // terminal addon creates the PTY at the correct size before the child
    // process starts. Prevents TUI apps from seeing a stale 80x24 size.
    let mut extra_obj: serde_json::Value =
        serde_json::from_str(extra).unwrap_or(serde_json::json!({}));
    if let Some(cols) = init_payload.get("cols").and_then(|v| v.as_u64()) {
        extra_obj["init_cols"] = serde_json::json!(cols);
    }
    if let Some(rows) = init_payload.get("rows").and_then(|v| v.as_u64()) {
        extra_obj["init_rows"] = serde_json::json!(rows);
    }
    let extra = extra_obj.to_string();

    tracing::info!(
        "pane {} session create: cwd={:?}, extra={}",
        pane_id,
        cwd,
        extra
    );
    let (extra_out, collection) = ctx
        .addon_manager
        .on_create(pane_id, tab_id, session_id, cwd, &extra, pane_kind)
        .await
        .map_err(|e| e.to_string())?;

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
    Ok(())
}

/// Create the pane's addon session unless one is already alive. The check and
/// the create run under one lock: two attaches to the same pane would otherwise
/// both see "no session" and start two PTYs on it.
pub(crate) async fn ensure_addon_session(
    ctx: &AppContext,
    pane_id: i32,
    tab_id: i32,
    session_id: i32,
    pane_kind: &str,
    cwd: Option<&str>,
    extra: &str,
    init_payload: &serde_json::Value,
) -> Result<bool, String> {
    let _guard = ctx.addon_manager.session_create_lock().await;
    if ctx.addon_manager.has_pane_session(pane_kind, pane_id).await {
        return Ok(false);
    }
    create_addon_session(
        ctx,
        pane_id,
        tab_id,
        session_id,
        pane_kind,
        cwd,
        extra,
        init_payload,
    )
    .await?;
    Ok(true)
}

/// Start the addon session for a pane without requiring a WebSocket client.
/// HTTP origin servers use the same lifecycle as terminal streams: the addon
/// creates its serve session in `on_create`, and only then can it subscribe to
/// output or accept framed input.
pub(crate) async fn ensure_pane_session(ctx: &AppContext, pane_id: i32) -> Result<bool, String> {
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("pane {pane_id} not found"))?;
    let tab = ctx
        .db
        .get_tab(pane.tab_id)
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("tab {} not found", pane.tab_id))?;
    let cwd = super::helpers::resolve_pane_cwd(&ctx.db, pane_id).await;
    ensure_addon_session(
        ctx,
        pane_id,
        tab.id,
        tab.session_id,
        &pane.kind,
        cwd.as_deref(),
        &pane.extra.to_string(),
        &serde_json::json!({}),
    )
    .await
}

async fn handle_pane_stream(socket: WebSocket, pane_id: i32, ctx: Arc<AppContext>, auth: AuthUser) {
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
    let (pane_kind, tab_id, session_id, extra) = {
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
            tab.session_id,
            pane.extra.to_string(),
        )
    };

    // Parse the init payload to extract cwd and initial terminal grid size.
    let init_payload = serde_json::from_slice::<serde_json::Value>(&init.data).unwrap_or_default();

    // Resolve the working directory from the session (pane → tab → session),
    // falling back to the frontend-supplied CWD for legacy panes.
    let cwd = super::helpers::resolve_pane_cwd(&ctx.db, pane_id)
        .await
        .or_else(|| {
            init_payload
                .get("cwd")
                .and_then(|c| c.as_str())
                .map(|s| s.to_string())
        });

    // A pane whose addon session is still alive is joined, not recreated:
    // `on_create` spawns a new PTY and replays the previous screen into it, so
    // a second client — or a reconnect — would otherwise put a second shell on
    // the same pane and interleave both outputs in one terminal.
    let created = match ensure_addon_session(
        &ctx,
        pane_id,
        tab_id,
        session_id,
        &pane_kind,
        cwd.as_deref(),
        &extra,
        &init_payload,
    )
    .await
    {
        Ok(created) => created,
        Err(e) => {
            tracing::warn!("on_create failed for pane {}: {}", pane_id, e);
            return;
        }
    };
    if !created {
        tracing::info!("pane {} attach: joining the live addon session", pane_id);
    }

    // Subscribe to addon output
    let (mut output_rx, stream_id) = match ctx.addon_manager.init_stream(&pane_kind, pane_id).await
    {
        Ok(v) => v,
        // The addon has no session for this pane after all (it was destroyed,
        // or the addon process restarted): drop the stale record, start one
        // and subscribe again.
        Err(e) if !created && e.code != zem_addon_protocol::ERR_PERMISSION_DENIED => {
            tracing::info!(
                "pane {} attach: no addon session ({}), creating one",
                pane_id,
                e
            );
            ctx.addon_manager
                .end_pane_session(&pane_kind, pane_id)
                .await;
            if let Err(e) = ensure_addon_session(
                &ctx,
                pane_id,
                tab_id,
                session_id,
                &pane_kind,
                cwd.as_deref(),
                &extra,
                &init_payload,
            )
            .await
            {
                tracing::warn!("on_create failed for pane {}: {}", pane_id, e);
                return;
            }
            match ctx.addon_manager.init_stream(&pane_kind, pane_id).await {
                Ok(v) => v,
                Err(e) => {
                    tracing::warn!("init_stream failed for pane {}: {}", pane_id, e);
                    return;
                }
            }
        }
        Err(e) => {
            tracing::warn!("init_stream failed for pane {}: {}", pane_id, e);
            return;
        }
    };

    let addon_mgr = ctx.addon_manager.clone();
    let pane_kind_clone = pane_kind.clone();

    // Output relay: addon output -> WebSocket
    let tx_clone = tx.clone();
    let mut output_relay = tokio::spawn(async move {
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

    // Clones for the teardown below: this client must leave the pane's stream
    // set when the WebSocket goes away (see the cleanup after the select).
    let cleanup_stream_mgr = input_reader_stream_mgr.clone();
    let cleanup_addon_mgr = addon_mgr.clone();
    let cleanup_pane_kind = pane_kind_clone.clone();

    let input_context = zem_addon_protocol::ExecutionContext {
        caller: Some(auth.caller_context()),
        session_id: Some(session_id),
    };
    // Input reader: WebSocket -> addon. Clients send raw binary frames after
    // the JSON init (`[kind: u8][payload]`); legacy JSON text frames are still
    // accepted. Decoding binary input avoids serializing every keystroke as a
    // JSON array of byte values.
    let mut input_reader = tokio::spawn(async move {
        while let Some(Ok(message)) = receiver.next().await {
            let input = match message {
                Message::Text(data) => serde_json::from_str::<super::api_types::WsPaneInput>(&data).ok(),
                Message::Binary(data) => {
                    let Some((&kind, payload)) = data.split_first() else {
                        continue;
                    };
                    let kind = match kind {
                        1 => "input",
                        2 => "resize",
                        3 => "close",
                        _ => continue,
                    };
                    Some(super::api_types::WsPaneInput {
                        pane_id,
                        data: payload.to_vec(),
                        kind: kind.to_string(),
                    })
                }
                _ => continue,
            };
            if let Some(input) = input {
                match input.kind.as_str() {
                    "input" => {
                        let started = std::time::Instant::now();
                        let result = input_reader_addon_mgr
                            .write_input(
                                &input_reader_pane_kind,
                                pane_id,
                                &input.data,
                                &input_context,
                            )
                            .await;
                        let took = started.elapsed();
                        if took > std::time::Duration::from_millis(20) {
                            tracing::warn!(
                                pane = pane_id,
                                bytes = input.data.len(),
                                rpc_ms = took.as_millis(),
                                "trace: slow write_input rpc"
                            );
                        }
                        if let Err(e) = result {
                            tracing::warn!("write_input failed for pane {}: {}", pane_id, e);
                        }
                    }
                    "resize" => {
                        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&input.data) {
                            // A resize without a usable grid is dropped rather
                            // than defaulted. Guessing 80x24 for a pane that
                            // never reported is what made every reattached
                            // terminal look pinned to a fake default size.
                            let cols = v.get("cols").and_then(|c| c.as_u64());
                            let rows = v.get("rows").and_then(|r| r.as_u64());
                            let (cols, rows) = match (cols, rows) {
                                (Some(c), Some(r)) if c > 0 && r > 0 => {
                                    (c.min(u16::MAX as u64) as u16, r.min(u16::MAX as u64) as u16)
                                }
                                _ => {
                                    tracing::debug!(
                                        "pane {} resize dropped: no usable grid in payload",
                                        pane_id
                                    );
                                    continue;
                                }
                            };
                            let field = |name: &str| {
                                v.get(name)
                                    .and_then(|x| x.as_u64())
                                    .map(|n| n.min(u16::MAX as u64) as u16)
                            };
                            let width_px = field("width_px").unwrap_or(0);
                            let height_px = field("height_px").unwrap_or(0);
                            let cell_w = field("cell_w").unwrap_or(0);
                            let cell_h = field("cell_h").unwrap_or(0);
                            if let Some(size) = input_reader_stream_mgr
                                .record_resize(
                                    pane_id,
                                    input_reader_stream_id,
                                    cols,
                                    rows,
                                    width_px,
                                    height_px,
                                    cell_w,
                                    cell_h,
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
    let mut ws_sender = tokio::spawn(async move {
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

    // A stream that is already open outlives the request that authorised it, so
    // it re-checks the identity it was opened with: revoking the device or
    // removing the user has to stop the keystrokes, not just the next handshake.
    let mut watchdog = spawn_stream_watchdog(ctx.db.clone(), &auth);
    let mut revoked = false;

    // Wait for either task to complete (WebSocket disconnect)
    tokio::select! {
        _ = &mut output_relay => {},
        _ = &mut input_reader => {},
        _ = &mut ws_sender => {},
        _ = &mut watchdog => { revoked = true; },
    }

    watchdog.abort();

    // The socket halves are owned by these tasks, and dropping a JoinHandle only
    // detaches its task: on revocation, without an explicit abort the connection
    // would stay open and the detached reader would keep feeding keystrokes into
    // the PTY. An ordinary disconnect is left alone so output already queued for
    // the client still drains.
    if revoked {
        output_relay.abort();
        input_reader.abort();
        ws_sender.abort();
    }

    // Unregister this client's stream before handing the connection back.
    // `record_resize` takes the minimum grid over every registered stream, so
    // an entry left behind by a closed connection keeps counting with the last
    // size it reported: the pane can then never grow past it again, which
    // presents as every reattached terminal pinned to a stale, too-small grid.
    // Removing the stream recomputes that minimum, and the addon is told about
    // the recovered size so the PTY's winsize follows.
    if let Some(size) = cleanup_stream_mgr.unregister(pane_id, stream_id).await {
        let _ = cleanup_addon_mgr
            .on_resize(
                &cleanup_pane_kind,
                pane_id,
                size.cols,
                size.rows,
                size.width_px,
                size.height_px,
            )
            .await;
    }
}

async fn ws_task_stream(
    ws: WebSocketUpgrade,
    Path(run_id): Path<i32>,
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    token: WsToken,
) -> Result<Response, StatusCode> {
    if !token.for_resource("task", run_id) {
        tracing::warn!(
            user = %auth.username,
            requested = run_id,
            minted_for = ?token.resource_id,
            "task stream token does not match the run"
        );
        return Err(StatusCode::FORBIDDEN);
    }

    // Starting a task runs its script as the server user, so the stream that
    // starts one is a write surface. `allowed_runners` still decides whose run
    // it may be; this decides who may ask at all.
    if !role_has_permission(&auth.role, &Permission::Write) {
        tracing::warn!(
            user = %auth.username,
            "read-only caller refused a task stream"
        );
        return Err(StatusCode::FORBIDDEN);
    }

    Ok(ws.on_upgrade(move |socket| handle_task_stream(socket, run_id, ctx, auth)))
}

async fn handle_task_stream(socket: WebSocket, _run_id: i32, ctx: Arc<AppContext>, auth: AuthUser) {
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
    let user_id = auth.uuid.clone();
    let session_id = init.session_id;
    let tx_clone = tx.clone();

    // Run task
    tokio::spawn(async move {
        match runner
            .run_task(&db, session_id, &task_name, &user_id, output_tx)
            .await
        {
            Ok(run) => {
                let msg = super::api_types::WsTaskOutput {
                    session_id,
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
                    session_id,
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
    let mut output_relay = tokio::spawn(async move {
        while let Some(line) = output_rx.recv().await {
            let msg = super::api_types::WsTaskOutput {
                session_id,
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
    let cancel_session_id = init.session_id;
    let mut input_reader = tokio::spawn(async move {
        while let Some(Ok(Message::Text(data))) = receiver.next().await {
            if let Ok(input) = serde_json::from_str::<super::api_types::WsTaskInput>(&data) {
                if input.kind == "cancel" {
                    let _ = cancel_ctx
                        .task_runner
                        .cancel_task(cancel_session_id, &cancel_task_name)
                        .await;
                    break;
                }
            }
        }
    });

    // Forward to WebSocket
    let mut ws_sender = tokio::spawn(async move {
        while let Some(data) = rx.recv().await {
            if sender.send(Message::Text(data.into())).await.is_err() {
                break;
            }
        }
    });

    // As with the pane stream: an open run keeps its authority until the socket
    // closes, so the identity behind it is re-checked while it runs.
    let mut watchdog = spawn_stream_watchdog(ctx.db.clone(), &auth);
    let mut revoked = false;

    tokio::select! {
        _ = &mut output_relay => {},
        _ = &mut input_reader => {},
        _ = &mut ws_sender => {},
        _ = &mut watchdog => { revoked = true; },
    }

    watchdog.abort();

    // Same reason as the pane stream: the socket halves live in these tasks, so
    // on revocation they have to be aborted for the connection to close. A
    // finished run is left alone so the exit message still reaches the client.
    if revoked {
        output_relay.abort();
        input_reader.abort();
        ws_sender.abort();
    }

    // Cancel task when WebSocket disconnects
    let _ = ctx
        .task_runner
        .cancel_task(session_id, &task_name_cancel)
        .await;
}
