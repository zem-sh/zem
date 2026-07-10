use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    CreateWorkspaceRequest, CreateWorkspaceResponse, DeleteWorkspaceRequest,
    DeleteWorkspaceResponse, GetWorkspaceRequest, GetWorkspaceResponse, ListWorkspacesRequest,
    ListWorkspacesResponse, UpdateWorkspaceRequest, UpdateWorkspaceResponse,
    Workspace as ProtoWorkspace,
};
use crate::types::Workspace;
use serde_json::json;
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;

use crate::util::time::now_rfc3339;

pub(super) fn workspace_to_proto(ws: Workspace) -> ProtoWorkspace {
    ProtoWorkspace {
        id: ws.id,
        name: ws.name,
        session_id: ws.session_id,
        cwd: ws.cwd,
        icon: ws.icon,
        position: ws.position,
        pinned: ws.pinned,
        active_environment_id: ws.active_environment_id,
        created_at: ws.created_at,
        updated_at: ws.updated_at,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn list_workspaces(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListWorkspacesRequest>,
) -> connectrpc::ServiceResult<ListWorkspacesResponse> {
    let req = request.view();
    if req.session_id == 0 {
        return Err(ConnectError::new(ErrorCode::InvalidArgument, "session_id is required".to_string()));
    }
    let db = ctx.db();
    let workspaces = db.list_workspaces_by_session(req.session_id).await.map_err(internal_err)?;
    let proto_workspaces = workspaces.into_iter().map(workspace_to_proto).collect();
    Response::ok(ListWorkspacesResponse {
        workspaces: proto_workspaces,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn create_workspace(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, CreateWorkspaceRequest>,
) -> connectrpc::ServiceResult<CreateWorkspaceResponse> {
    let req = request.view();
    let db = ctx.db();
    let session_id = req.session_id.ok_or_else(|| ConnectError::new(ErrorCode::InvalidArgument, "session_id is required".to_string()))?;

    let existing = db.list_workspaces_by_session(session_id).await.map_err(internal_err)?;
    if let Some(ws) = existing.iter().find(|w| w.name == req.name) {
        return Response::ok(CreateWorkspaceResponse {
            workspace: Some(workspace_to_proto(ws.clone())).into(),
            __buffa_unknown_fields: ::buffa::UnknownFields::default(),
        });
    }

    let mut ws = Workspace::new(req.name.to_string(), session_id);
    ws.cwd = req.cwd.as_ref().map(|s| s.to_string());
    ws.icon = req.icon.as_ref().map(|s| s.to_string());
    ws.position = existing.len() as u32;

    let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;

    let event_payload = json!({
        "workspace_id": ws.id,
        "name": ws.name,
        "cwd": ws.cwd,
    });
    ctx.addon_manager().fire_app_event("workspace_created", &event_payload).await;
    ctx.broadcast_event("workspace_created", &event_payload);

    Response::ok(CreateWorkspaceResponse {
        workspace: Some(workspace_to_proto(ws)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn get_workspace(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, GetWorkspaceRequest>,
) -> connectrpc::ServiceResult<GetWorkspaceResponse> {
    let req = request.view();
    let db = ctx.db();
    let ws = db
        .get_workspace(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "workspace not found".to_string()))?;
    Response::ok(GetWorkspaceResponse {
        workspace: Some(workspace_to_proto(ws)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn update_workspace(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, UpdateWorkspaceRequest>,
) -> connectrpc::ServiceResult<UpdateWorkspaceResponse> {
    let req = request.view();
    let db = ctx.db();
    let mut ws = db
        .get_workspace(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "workspace not found".to_string()))?;

    if let Some(name) = &req.name {
        ws.name = name.to_string();
    }
    if let Some(cwd) = &req.cwd {
        ws.cwd = Some(cwd.to_string());
    }
    if let Some(icon) = &req.icon {
        ws.icon = Some(icon.to_string());
    }
    if let Some(pinned) = req.pinned {
        ws.pinned = pinned;
    }
    if let Some(active_environment_id) = req.active_environment_id {
        ws.active_environment_id = Some(active_environment_id);
    }
    ws.updated_at = now_rfc3339();

    let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;
    Response::ok(UpdateWorkspaceResponse {
        workspace: Some(workspace_to_proto(ws)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn delete_workspace(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, DeleteWorkspaceRequest>,
) -> connectrpc::ServiceResult<DeleteWorkspaceResponse> {
    let req = request.view();
    let workspace_id = req.id;
    let db = ctx.db();
    db.delete_workspace(workspace_id).await.map_err(internal_err)?;

    let event_payload = json!({
        "workspace_id": workspace_id,
    });
    ctx.addon_manager().fire_app_event("workspace_deleted", &event_payload).await;
    ctx.broadcast_event("workspace_deleted", &event_payload);

    Response::ok(DeleteWorkspaceResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
