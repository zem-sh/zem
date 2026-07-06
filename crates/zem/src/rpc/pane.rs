use std::sync::Arc;

use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;
use connectrpc::ServiceStream;
use futures_util::StreamExt;
use tokio::sync::mpsc;

use crate::zem::{
    CreatePaneRequest, CreatePaneResponse, DeletePaneRequest, DeletePaneResponse, GetPaneRequest,
    GetPaneResponse, ListPanesRequest, ListPanesResponse, Pane as ProtoPane, PaneInput,
    PaneOutput, UpdatePaneRequest, UpdatePaneResponse,
};
use crate::types::{self, Pane};
use serde_json::json;

use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::constant::strings::PANE_KIND_TERMINAL;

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
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn list_panes(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListPanesRequest>,
) -> connectrpc::ServiceResult<ListPanesResponse> {
    let req = request.view();
    let db = ctx.db();
    let panes = if let Some(tab_id) = req.tab_id {
        db.list_panes_by_tab(tab_id).await.map_err(internal_err)?
    } else {
        db.list_panes(req.workspace_id)
            .await
            .map_err(internal_err)?
    };
    let proto_panes = panes.into_iter().map(pane_to_proto).collect();
    Response::ok(ListPanesResponse {
        panes: proto_panes,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn create_pane(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, CreatePaneRequest>,
) -> connectrpc::ServiceResult<CreatePaneResponse> {
    let req = request.view();
    let mut pane = Pane::new(req.tab_id, req.kind.to_string(), req.name.to_string());
    pane.icon = req.icon.as_deref().map(|s| s.to_string());
    pane.description = req.description.as_deref().map(|s| s.to_string());
    pane.cwd = req.cwd.as_deref().map(|s| s.to_string());
    pane.width = req.width;
    pane.height = req.height;
    pane.column_idx = req.column_idx.unwrap_or(0);
    pane.row_idx = req.row_idx.unwrap_or(0);
    pane.position = req.position.unwrap_or(0);
    pane.collection = req.collection.as_deref().map(|s| s.to_string());
    if let Some(extra_str) = &req.extra {
        if let Ok(extra_val) = serde_json::from_str(extra_str) {
            pane.extra = extra_val;
        }
    }

    let db = ctx.db();
    let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;

    let event_payload = json!({
        "pane_id": pane.id,
        "tab_id": pane.tab_id,
        "kind": pane.kind,
        "name": pane.name,
    });
    ctx.addon_manager().fire_app_event("pane_created", &event_payload).await;
    ctx.broadcast_event("pane_created", &event_payload);

    Response::ok(CreatePaneResponse {
        pane: Some(pane_to_proto(pane)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn get_pane(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetPaneRequest>,
) -> connectrpc::ServiceResult<GetPaneResponse> {
    let req = request.view();
    let db = ctx.db();
    let pane = db
        .get_pane(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "pane not found".to_string()))?;
    Response::ok(GetPaneResponse {
        pane: Some(pane_to_proto(pane)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn update_pane(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, UpdatePaneRequest>,
) -> connectrpc::ServiceResult<UpdatePaneResponse> {
    let req = request.view();
    let original = {
        let db = ctx.db();
        db.get_pane(req.id)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "pane not found".to_string()))?
    };

    let mut pane = original.clone();

    if let Some(name) = &req.name {
        pane.name = name.to_string();
    }
    if let Some(ref icon) = req.icon {
        pane.icon = Some(icon.to_string());
    }
    if let Some(ref description) = req.description {
        pane.description = Some(description.to_string());
    }
    if let Some(ref cwd) = req.cwd {
        pane.cwd = Some(cwd.to_string());
    }
    if let Some(ref status) = req.status {
        pane.status = match status.as_ref() {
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
    if let Some(extra_str) = &req.extra {
        if let Ok(extra) = serde_json::from_str(extra_str) {
            pane.extra = extra;
        }
    }
    if let Some(ref collection) = req.collection {
        pane.collection = Some(collection.to_string());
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
        return Response::ok(UpdatePaneResponse {
            pane: Some(pane_to_proto(pane)).into(),
            __buffa_unknown_fields: ::buffa::UnknownFields::default(),
        });
    }

    pane.updated_at = crate::util::time::now_rfc3339();

    let new_status = pane.status.to_string();
    let pane_id = pane.id;
    let pane = {
        let db = ctx.db();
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

    Response::ok(UpdatePaneResponse {
        pane: Some(pane_to_proto(pane)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn delete_pane(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, DeletePaneRequest>,
) -> connectrpc::ServiceResult<DeletePaneResponse> {
    let req = request.view();
    let pane_id = req.id;

    let pane_kind = {
        let db_lock = ctx.db();
        match db_lock.get_pane(pane_id).await {
            Ok(Some(pane)) => pane.kind,
            _ => PANE_KIND_TERMINAL.to_string(),
        }
    };

    let _ = ctx.addon_manager().on_destroy(&pane_kind, pane_id, "user").await;

    {
        let db_lock = ctx.db();
        db_lock.delete_pane(pane_id).await.map_err(internal_err)?;
    }

    let event_payload = json!({
        "pane_id": pane_id,
    });
    ctx.addon_manager().fire_app_event("pane_deleted", &event_payload).await;
    ctx.broadcast_event("pane_deleted", &event_payload);

    Response::ok(DeletePaneResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn stream_pane(
    ctx: &dyn ServiceContext,
    mut inbound: connectrpc::InboundStream<PaneInput>,
) -> Result<Response<ServiceStream<PaneOutput>>, ConnectError> {
    let (tx, rx) = mpsc::channel(128);
    let addon_manager = ctx.addon_manager();
    let db = ctx.db();

    // Read the first message (must be "init")
    let init_msg = inbound
        .next()
        .await
        .ok_or_else(|| ConnectError::new(ErrorCode::Internal, "stream closed before init".to_string()))?
        .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

    if init_msg.kind() != "init" {
        return Err(ConnectError::new(
            ErrorCode::FailedPrecondition,
            format!("expected init message, got: {}", init_msg.kind()),
        ));
    }

    let pane_id = init_msg.pane_id();

    if addon_manager.stream_manager().has_stream(pane_id).await {
        return Err(ConnectError::new(
            ErrorCode::FailedPrecondition,
            format!("pane {} already has an active stream", pane_id),
        ));
    }

    // Look up the pane to get its kind, tab info, and workspace_id
    let (pane_kind, tab_id, workspace_id, extra) = {
        let db_lock = db;
        let pane = db_lock
            .get_pane(pane_id)
            .await
            .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?
            .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, format!("pane {} not found", pane_id)))?;
        let tab = db_lock
            .get_tab(pane.tab_id)
            .await
            .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?
            .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, format!("tab {} not found", pane.tab_id)))?;
        (pane.kind, pane.tab_id, tab.workspace_id, pane.extra.to_string())
    };

    // Parse init data for cwd
    let cwd = serde_json::from_slice::<serde_json::Value>(init_msg.data())
        .ok()
        .and_then(|v| v.get("cwd").and_then(|c| c.as_str()).map(|s| s.to_string()));

    // Create the addon session
    let (extra_out, _collection) = addon_manager
        .on_create(pane_id, tab_id, workspace_id, cwd.as_deref(), &extra, &pane_kind)
        .await
        .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

    if !extra_out.is_empty() {
        let db_lock = db;
        if let Ok(Some(mut pane)) = db_lock.get_pane(pane_id).await {
            pane.extra = serde_json::from_str(&extra_out).unwrap_or(pane.extra);
            pane.updated_at = crate::util::time::now_rfc3339();
            let _ = db_lock.upsert_pane(&pane).await;
        }
    }

    // Subscribe to addon output stream (mpsc, not broadcast)
    let mut output_rx = addon_manager
        .init_stream(&pane_kind, pane_id)
        .await
        .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

    let addon_mgr = Arc::clone(ctx.addon_manager());
    let pane_kind_str = pane_kind.to_string();

    // Output relay task
    let tx_clone = tx.clone();
    let output_relay = tokio::spawn(async move {
        while let Some(output_event) = output_rx.recv().await {
            match output_event {
                crate::PaneOutputEvent::Data(data) => {
                    let pane_output = PaneOutput {
                        pane_id,
                        data,
                        kind: "output".to_string(),
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    };
                    if tx_clone.send(Ok(pane_output)).await.is_err() {
                        break;
                    }
                }
                crate::PaneOutputEvent::Exit(data) => {
                    let pane_output = PaneOutput {
                        pane_id,
                        data,
                        kind: "exit".to_string(),
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    };
                    let _ = tx_clone.send(Ok(pane_output)).await;
                    break;
                }
            }
        }
    });

    // Input reader task
    let input_reader = tokio::spawn(async move {
        while let Some(result) = inbound.next().await {
            match result {
                Ok(input) => {
                    let kind = input.kind();
                    match kind {
                        "input" => {
                            if let Err(e) = addon_mgr.write_input(&pane_kind_str, pane_id, input.data()).await {
                                tracing::warn!("write_input failed for pane {}: {}", pane_id, e);
                            }
                        }
                        "resize" => {
                            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(input.data()) {
                                let cols = v.get("cols").and_then(|c| c.as_u64()).unwrap_or(80) as u16;
                                let rows = v.get("rows").and_then(|r| r.as_u64()).unwrap_or(24) as u16;
                                let width_px = v.get("width_px").and_then(|w| w.as_u64()).unwrap_or(640) as u16;
                                let height_px = v.get("height_px").and_then(|h| h.as_u64()).unwrap_or(384) as u16;
                                if let Err(e) = addon_mgr.on_resize(&pane_kind_str, pane_id, cols, rows, width_px, height_px).await {
                                    tracing::warn!("on_resize failed for pane {}: {}", pane_id, e);
                                }
                            }
                        }
                        "close" => {
                            if let Err(e) = addon_mgr.on_destroy(&pane_kind_str, pane_id, "client").await {
                                tracing::warn!("on_destroy failed for pane {}: {}", pane_id, e);
                            }
                            break;
                        }
                        _ => {}
                    }
                }
                Err(_) => {
                    if let Err(e) = addon_mgr.on_destroy(&pane_kind_str, pane_id, "disconnect").await {
                        tracing::warn!("on_destroy failed for pane {}: {}", pane_id, e);
                    }
                    break;
                }
            }
        }
    });

    // Use select! to cancel both tasks when either completes
    tokio::spawn(async move {
        tokio::select! {
            _ = output_relay => {},
            _ = input_reader => {},
        }
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
    Response::ok(Box::pin(stream))
}
