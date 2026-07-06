use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    ListTabsRequest, ListTabsResponse, CreateTabRequest, CreateTabResponse,
    UpdateTabRequest, UpdateTabResponse, DeleteTabRequest, DeleteTabResponse,
    Tab as ProtoTab,
};
use crate::types::Tab;
use serde_json::json;
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;

pub(super) fn tab_to_proto(t: Tab) -> ProtoTab {
    ProtoTab {
        id: t.id,
        workspace_id: t.workspace_id,
        name: t.name,
        icon: None,
        position: t.position,
        pinned: false,
        created_at: t.created_at,
        updated_at: t.updated_at,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn list_tabs(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListTabsRequest>,
) -> connectrpc::ServiceResult<ListTabsResponse> {
    let req = request.view();
    let db = ctx.db();
    let tabs = db.list_tabs(req.workspace_id).await.map_err(internal_err)?;
    let proto_tabs = tabs.into_iter().map(tab_to_proto).collect();
    Response::ok(ListTabsResponse {
        tabs: proto_tabs,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn create_tab(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, CreateTabRequest>,
) -> connectrpc::ServiceResult<CreateTabResponse> {
    let req = request.view();
    let db = ctx.db();
    let tab = db.create_tab(req.workspace_id, &req.name, None).await.map_err(internal_err)?;

    let event_payload = json!({
        "tab_id": tab.id,
        "workspace_id": tab.workspace_id,
        "name": tab.name,
    });
    ctx.addon_manager().fire_app_event("tab_created", &event_payload).await;
    ctx.broadcast_event("tab_created", &event_payload);

    Response::ok(CreateTabResponse {
        tab: Some(tab_to_proto(tab)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn update_tab(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, UpdateTabRequest>,
) -> connectrpc::ServiceResult<UpdateTabResponse> {
    let req = request.view();
    let db = ctx.db();
    let mut tab = db.get_tab(req.id).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "tab not found".to_string()))?;

    if let Some(name) = &req.name {
        tab.name = name.to_string();
    }
    if let Some(position) = req.position {
        tab.position = position;
    }

    let tab = db.update_tab(req.id, Some(&tab.name), None, Some(tab.position), Some(tab.pinned)).await.map_err(internal_err)?;

    let event_payload = json!({
        "tab_id": tab.id,
        "workspace_id": tab.workspace_id,
        "name": tab.name,
    });
    ctx.addon_manager().fire_app_event("tab_updated", &event_payload).await;
    ctx.broadcast_event("tab_updated", &event_payload);

    Response::ok(UpdateTabResponse {
        tab: Some(tab_to_proto(tab)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn delete_tab(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, DeleteTabRequest>,
) -> connectrpc::ServiceResult<DeleteTabResponse> {
    let req = request.view();
    let db = ctx.db();
    db.delete_tab(req.id).await.map_err(internal_err)?;

    let event_payload = json!({
        "tab_id": req.id,
    });
    ctx.addon_manager().fire_app_event("tab_deleted", &event_payload).await;
    ctx.broadcast_event("tab_deleted", &event_payload);

    Response::ok(DeleteTabResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
