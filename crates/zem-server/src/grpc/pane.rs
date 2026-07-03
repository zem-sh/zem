use std::pin::Pin;

use futures_util::Stream;
use tokio::sync::mpsc;
use tonic::{Request, Response, Status, Streaming};

use zem_common::proto_addon_lifecycle::OutputEvent;
use zem_common::proto::{
    CreatePaneRequest, CreatePaneResponse, DeletePaneRequest, DeletePaneResponse, GetPaneRequest,
    GetPaneResponse, ListPanesRequest, ListPanesResponse, Pane as ProtoPane, PaneInput,
    PaneOutput, UpdatePaneRequest, UpdatePaneResponse,
};
use zem_common::types::{self, Pane};
use serde_json::json;

use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::constant::defaults::{DEFAULT_COLS, DEFAULT_HEIGHT_PX, DEFAULT_ROWS, DEFAULT_WIDTH_PX};
use crate::constant::strings::{
    OUTPUT_KIND_DATA, PANE_KIND_TERMINAL, STREAM_KIND_FOCUS, STREAM_KIND_INIT, STREAM_KIND_INPUT,
    STREAM_KIND_RESIZE,
};
use crate::util::time::now_rfc3339;

pub(super) type StreamPaneStream =
    Pin<Box<dyn Stream<Item = Result<PaneOutput, Status>> + Send>>;

pub(super) fn pane_to_proto(p: Pane) -> ProtoPane {
    ProtoPane {
        id: p.id,
        tab_id: p.tab_id,
        kind: p.kind,
        name: p.name,
        icon: p.icon,
        description: p.description,
        cwd: p.cwd,
        status: p.status.to_string(),
        width: p.width,
        height: p.height,
        position: p.position,
        column_idx: p.column_idx,
        row_idx: p.row_idx,
        extra: serde_json::to_string(&p.extra).unwrap_or_default(),
        collection: p.collection,
        created_at: p.created_at,
        updated_at: p.updated_at,
    }
}

pub(super) async fn list_panes(
    ctx: &dyn ServiceContext,
    request: Request<ListPanesRequest>,
) -> Result<Response<ListPanesResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let panes = if let Some(tab_id) = req.tab_id {
        db.list_panes_by_tab(tab_id).await.map_err(internal_err)?
    } else {
        db.list_panes(req.workspace_id)
            .await
            .map_err(internal_err)?
    };
    let proto_panes = panes.into_iter().map(pane_to_proto).collect();
    Ok(Response::new(ListPanesResponse { panes: proto_panes }))
}

pub(super) async fn create_pane(
    ctx: &dyn ServiceContext,
    request: Request<CreatePaneRequest>,
) -> Result<Response<CreatePaneResponse>, Status> {
    let req = request.into_inner();
    let mut pane = Pane::new(req.tab_id, req.kind, req.name);
    pane.icon = req.icon;
    pane.description = req.description;
    pane.cwd = req.cwd;
    pane.width = req.width;
    pane.height = req.height;
    pane.column_idx = req.column_idx.unwrap_or(0);
    pane.row_idx = req.row_idx.unwrap_or(0);
    pane.position = req.position.unwrap_or(0);
    pane.collection = req.collection;
    if let Some(extra_str) = req.extra {
        if let Ok(extra_val) = serde_json::from_str(&extra_str) {
            pane.extra = extra_val;
        }
    }

    let db = ctx.db().lock().await;
    let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;

    let event_payload = json!({
        "pane_id": pane.id,
        "tab_id": pane.tab_id,
        "kind": pane.kind,
        "name": pane.name,
    });
    ctx.addon_manager().fire_app_event("pane_created", &event_payload).await;
    ctx.broadcast_event("pane_created", &event_payload);

    Ok(Response::new(CreatePaneResponse {
        pane: Some(pane_to_proto(pane)),
    }))
}

pub(super) async fn get_pane(
    ctx: &dyn ServiceContext,
    request: Request<GetPaneRequest>,
) -> Result<Response<GetPaneResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let pane = db
        .get_pane(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| Status::not_found("pane not found"))?;
    Ok(Response::new(GetPaneResponse {
        pane: Some(pane_to_proto(pane)),
    }))
}

pub(super) async fn update_pane(
    ctx: &dyn ServiceContext,
    request: Request<UpdatePaneRequest>,
) -> Result<Response<UpdatePaneResponse>, Status> {
    let req = request.into_inner();
    let original = {
        let db = ctx.db().lock().await;
        db.get_pane(req.id)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?
    };

    let mut pane = original.clone();

    if let Some(name) = req.name {
        pane.name = name;
    }
    if req.icon.is_some() {
        pane.icon = req.icon;
    }
    if req.description.is_some() {
        pane.description = req.description;
    }
    if req.cwd.is_some() {
        pane.cwd = req.cwd;
    }
    if let Some(status) = req.status {
        pane.status = match status.as_str() {
            "running" => types::PaneStatus::Running,
            "error" => types::PaneStatus::Error,
            "success" => types::PaneStatus::Success,
            _ => types::PaneStatus::Idle,
        };
    }
    if let Some(w) = req.width {
        pane.width = Some(w);
    }
    if let Some(h) = req.height {
        pane.height = Some(h);
    }
    if let Some(p) = req.position {
        pane.position = p;
    }
    if let Some(t) = req.column_idx {
        pane.column_idx = t;
    }
    if let Some(p) = req.row_idx {
        pane.row_idx = p;
    }
    if let Some(extra_str) = req.extra {
        if let Ok(extra) = serde_json::from_str(&extra_str) {
            pane.extra = extra;
        }
    }
    if req.collection.is_some() {
        pane.collection = req.collection;
    }

    let changed = pane.name != original.name
        || pane.icon != original.icon
        || pane.description != original.description
        || pane.cwd != original.cwd
        || pane.status != original.status
        || pane.width != original.width
        || pane.height != original.height
        || pane.position != original.position
        || pane.column_idx != original.column_idx
        || pane.row_idx != original.row_idx
        || pane.extra != original.extra
        || pane.collection != original.collection;

    if !changed {
        return Ok(Response::new(UpdatePaneResponse {
            pane: Some(pane_to_proto(pane)),
        }));
    }

    pane.updated_at = now_rfc3339();

    let new_status = pane.status.to_string();
    let pane_id = pane.id;
    let pane = {
        let db = ctx.db().lock().await;
        db.upsert_pane(&pane).await.map_err(internal_err)?
    };

    let event_payload = json!({
        "pane_id": pane_id,
        "tab_id": pane.tab_id,
        "kind": pane.kind,
        "name": pane.name,
        "status": new_status,
    });
    ctx.addon_manager().fire_app_event("pane_updated", &event_payload).await;
    ctx.broadcast_event("pane_updated", &event_payload);

    Ok(Response::new(UpdatePaneResponse {
        pane: Some(pane_to_proto(pane)),
    }))
}

pub(super) async fn delete_pane(
    ctx: &dyn ServiceContext,
    request: Request<DeletePaneRequest>,
) -> Result<Response<DeletePaneResponse>, Status> {
    let req = request.into_inner();
    let pane_id = req.id;

    let pane_kind = {
        let db_lock = ctx.db().lock().await;
        match db_lock.get_pane(pane_id).await {
            Ok(Some(pane)) => pane.kind,
            _ => PANE_KIND_TERMINAL.to_string(),
        }
    };

    let _ = ctx.addon_manager().on_destroy(&pane_kind, pane_id, "user").await;

    {
        let db_lock = ctx.db().lock().await;
        db_lock.delete_pane(pane_id).await.map_err(internal_err)?;
    }

    let event_payload = json!({
        "pane_id": pane_id,
    });
    ctx.addon_manager().fire_app_event("pane_deleted", &event_payload).await;
    ctx.broadcast_event("pane_deleted", &event_payload);

    Ok(Response::new(DeletePaneResponse {}))
}

pub(super) async fn stream_pane(
    ctx: &dyn ServiceContext,
    request: Request<Streaming<PaneInput>>,
) -> Result<Response<StreamPaneStream>, Status> {
    let mut input_stream = request.into_inner();
    let (output_tx, output_rx) = mpsc::channel::<Result<PaneOutput, Status>>(64);

    let addon_manager = ctx.addon_manager().clone();
    let db = ctx.db().clone();

    tokio::spawn(async move {
        let mut pane_id: Option<i32> = None;
        let mut pane_name: Option<String> = None;
        let mut output_stream: Option<tonic::Streaming<OutputEvent>> = None;

        loop {
            tokio::select! {
                msg = input_stream.message() => {
                    match msg {
                        Ok(Some(input)) => {
                            let kind = input.kind.as_str();
                            let data = &input.data;

                            match kind {
                                STREAM_KIND_INIT => {
                                    let pid: i32 = input.pane_id;

                                    let init: serde_json::Value = if !data.is_empty() {
                                        serde_json::from_slice(data).unwrap_or(serde_json::Value::Null)
                                    } else {
                                        serde_json::Value::Null
                                    };

                                    let (pane_name_str, pane_cwd) = {
                                        let db_lock = db.lock().await;
                                        let kind = match db_lock.get_pane(pid).await {
                                            Ok(Some(pane)) => pane.kind,
                                            _ => PANE_KIND_TERMINAL.to_string(),
                                        };
                                        let cwd = db_lock.get_pane_cwd(pid).await.unwrap_or(None);
                                        (kind, cwd)
                                    };
                                    pane_name = Some(pane_name_str.clone());
                                    pane_id = Some(pid);

                                    let has_session = addon_manager.has_session(&pane_name_str, pid).await;
                                    if has_session {
                                        tracing::info!("StreamPane init: attaching to existing session for pane {}", pid);
                                        if let Err(e) = addon_manager.on_attach(
                                            pid, 0, 0, &init.to_string(), &pane_name_str,
                                        ).await {
                                            tracing::warn!("on_attach failed for pane {}: {}", pid, e);
                                        }
                                    } else {
                                        let cwd_str = pane_cwd.as_deref().unwrap_or("");
                                        match addon_manager.on_create(
                                            pid, 0, 0, Some(cwd_str), &init.to_string(), &pane_name_str,
                                        ).await {
                                            Ok((_extra, collection)) => {
                                                if let Some(ref collection) = collection {
                                                    let db_lock = db.lock().await;
                                                    if let Err(e) = db_lock.set_pane_collection(pid, Some(collection)).await {
                                                        tracing::warn!("failed to set collection for pane {}: {}", pid, e);
                                                    }
                                                }
                                            }
                                            Err(e) => {
                                                tracing::warn!("on_create failed for pane {}: {}", pid, e);
                                            }
                                        }
                                    }

                                    match addon_manager.init_stream(&pane_name_str, pid).await {
                                        Ok((_tx, stream)) => {
                                            output_stream = Some(stream);
                                        }
                                        Err(e) => {
                                            let _ = output_tx.send(Err(Status::internal(e.to_string()))).await;
                                            break;
                                        }
                                    }
                                }
                                STREAM_KIND_INPUT => {
                                    if let Some(pid) = pane_id {
                                        let name_str = pane_name.as_deref().unwrap_or(PANE_KIND_TERMINAL);
                                        if let Err(e) = addon_manager.write_input(name_str, pid, data).await {
                                            let _ = output_tx.send(Err(
                                                Status::internal(format!("write failed: {e}"))
                                            )).await;
                                            break;
                                        }
                                    }
                                }
                                STREAM_KIND_RESIZE => {
                                    if let Some(pid) = pane_id {
                                        let name_str = pane_name.as_deref().unwrap_or(PANE_KIND_TERMINAL);
                                        if let Ok(resize) = serde_json::from_slice::<serde_json::Value>(data) {
                                            let cols = resize.get("cols").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_COLS as u64) as u16;
                                            let rows = resize.get("rows").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_ROWS as u64) as u16;
                                            let width_px = resize.get("width_px").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_WIDTH_PX as u64) as u16;
                                            let height_px = resize.get("height_px").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_HEIGHT_PX as u64) as u16;
                                            let _ = addon_manager.on_resize(
                                                name_str, pid,
                                                cols, rows, width_px, height_px,
                                            ).await;
                                        }
                                    }
                                }
                                STREAM_KIND_FOCUS => {
                                    if let Some(pid) = pane_id {
                                        let name_str = pane_name.as_deref().unwrap_or(PANE_KIND_TERMINAL);
                                        let _ = addon_manager.on_focus(name_str, pid).await;
                                    }
                                }
                                _ => {}
                            }
                        }
                        Ok(None) => break,
                        Err(e) => {
                            tracing::warn!("PTY input stream error: {e}");
                            break;
                        }
                    }
                }

                result = async_output_read(&mut output_stream) => {
                    match result {
                        Some(Ok(event)) => {
                            let pid = pane_id.unwrap_or(0);
                            if !event.data.is_empty() {
                                let _ = output_tx.send(Ok(PaneOutput {
                                    pane_id: pid,
                                    data: event.data,
                                    kind: OUTPUT_KIND_DATA.to_string(),
                                })).await;
                            }
                            if event.exited {
                                let _ = output_tx.send(Ok(PaneOutput {
                                    pane_id: pid,
                                    data: Vec::new(),
                                    kind: "exit".to_string(),
                                })).await;

                                let name_str = pane_name.as_deref().unwrap_or("terminal");
                                addon_manager.deactivate_session(name_str, pid).await;
                                let _ = addon_manager.on_destroy(name_str, pid, "exit").await;
                                break;
                            }
                        }
                        Some(Err(e)) => {
                            tracing::warn!("Addon output error: {e}");
                            break;
                        }
                        None => {
                            break;
                        }
                    }
                }
            }
        }
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(output_rx);
    Ok(Response::new(Box::pin(stream)))
}

async fn async_output_read(
    rx: &mut Option<tonic::Streaming<OutputEvent>>,
) -> Option<Result<OutputEvent, tonic::Status>> {
    match rx {
        Some(stream) => stream.message().await.transpose(),
        None => std::future::pending().await,
    }
}
