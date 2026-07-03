use super::context::ServiceContext;
use super::helpers::internal_err;
use zem_common::proto::{
    CreateWorkspaceRequest, CreateWorkspaceResponse, DeleteWorkspaceRequest,
    DeleteWorkspaceResponse, GetWorkspaceRequest, GetWorkspaceResponse, ListWorkspacesRequest,
    ListWorkspacesResponse, UpdateWorkspaceRequest, UpdateWorkspaceResponse,
    Workspace as ProtoWorkspace,
};
use zem_common::types::Workspace;
use serde_json::json;
use tonic::{Request, Response, Status};

use crate::util::time::now_rfc3339;

pub(super) fn workspace_to_proto(ws: Workspace) -> ProtoWorkspace {
    ProtoWorkspace {
        id: ws.id,
        name: ws.name,
        cwd: ws.cwd,
        icon: ws.icon,
        position: ws.position,
        pinned: ws.pinned,
        active_environment_id: ws.active_environment_id,
        created_at: ws.created_at,
        updated_at: ws.updated_at,
    }
}

pub(super) async fn list_workspaces(
    ctx: &dyn ServiceContext,
    _request: Request<ListWorkspacesRequest>,
) -> Result<Response<ListWorkspacesResponse>, Status> {
    let db = ctx.db().lock().await;
    let workspaces = db.list_workspaces().await.map_err(internal_err)?;
    let proto_workspaces = workspaces.into_iter().map(workspace_to_proto).collect();
    Ok(Response::new(ListWorkspacesResponse {
        workspaces: proto_workspaces,
    }))
}

pub(super) async fn create_workspace(
    ctx: &dyn ServiceContext,
    request: Request<CreateWorkspaceRequest>,
) -> Result<Response<CreateWorkspaceResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;

    let existing = db.list_workspaces().await.map_err(internal_err)?;
    if let Some(ws) = existing.iter().find(|w| w.name == req.name) {
        return Ok(Response::new(CreateWorkspaceResponse {
            workspace: Some(workspace_to_proto(ws.clone())),
        }));
    }

    let mut ws = Workspace::new(req.name);
    ws.cwd = req.cwd;
    ws.icon = req.icon;
    ws.position = existing.len() as u32;

    let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;

    let event_payload = json!({
        "workspace_id": ws.id,
        "name": ws.name,
        "cwd": ws.cwd,
    });
    ctx.addon_manager().fire_app_event("workspace_created", &event_payload).await;
    ctx.broadcast_event("workspace_created", &event_payload);

    Ok(Response::new(CreateWorkspaceResponse {
        workspace: Some(workspace_to_proto(ws)),
    }))
}

pub(super) async fn get_workspace(
    ctx: &dyn ServiceContext,
    request: Request<GetWorkspaceRequest>,
) -> Result<Response<GetWorkspaceResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let ws = db
        .get_workspace(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| Status::not_found("workspace not found"))?;
    Ok(Response::new(GetWorkspaceResponse {
        workspace: Some(workspace_to_proto(ws)),
    }))
}

pub(super) async fn update_workspace(
    ctx: &dyn ServiceContext,
    request: Request<UpdateWorkspaceRequest>,
) -> Result<Response<UpdateWorkspaceResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let mut ws = db
        .get_workspace(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| Status::not_found("workspace not found"))?;

    if let Some(name) = req.name {
        ws.name = name;
    }
    if req.cwd.is_some() {
        ws.cwd = req.cwd;
    }
    if req.icon.is_some() {
        ws.icon = req.icon;
    }
    if let Some(pinned) = req.pinned {
        ws.pinned = pinned;
    }
    if req.active_environment_id.is_some() {
        ws.active_environment_id = req.active_environment_id;
    }
    ws.updated_at = now_rfc3339();

    let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;
    Ok(Response::new(UpdateWorkspaceResponse {
        workspace: Some(workspace_to_proto(ws)),
    }))
}

pub(super) async fn delete_workspace(
    ctx: &dyn ServiceContext,
    request: Request<DeleteWorkspaceRequest>,
) -> Result<Response<DeleteWorkspaceResponse>, Status> {
    let req = request.into_inner();
    let workspace_id = req.id;
    let db = ctx.db().lock().await;
    db.delete_workspace(workspace_id).await.map_err(internal_err)?;

    let event_payload = json!({
        "workspace_id": workspace_id,
    });
    ctx.addon_manager().fire_app_event("workspace_deleted", &event_payload).await;
    ctx.broadcast_event("workspace_deleted", &event_payload);

    Ok(Response::new(DeleteWorkspaceResponse {}))
}
