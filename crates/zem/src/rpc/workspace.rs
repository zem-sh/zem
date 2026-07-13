use std::sync::Arc;

use axum::extract::{Path, Query};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Extension, Json, Router};
use serde::Deserialize;
use utoipa::IntoParams;

use super::api_types::{ApiResponse, CreateWorkspaceBody, ListResponse, UpdateWorkspaceBody};
use super::context::AppContext;
use super::helpers::{not_found, Result};

use crate::types::Workspace;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_workspaces).post(create_workspace))
        .route("/{id}", get(get_workspace).put(update_workspace).delete(delete_workspace))
}

#[derive(Deserialize, IntoParams)]
struct ListParams {
    session_id: Option<i32>,
}

async fn list_workspaces(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<ListParams>,
) -> Result<Json<ApiResponse<ListResponse<Workspace>>>> {
    let session_id = params.session_id.unwrap_or(0);
    let workspaces = if session_id > 0 {
        ctx.db.list_workspaces_by_session(session_id).await?
    } else {
        ctx.db.list_workspaces().await?
    };
    Ok(Json(ApiResponse { data: ListResponse { items: workspaces } }))
}

async fn create_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<CreateWorkspaceBody>,
) -> Result<(StatusCode, Json<ApiResponse<Workspace>>)> {
    let session_id = body.session_id.unwrap_or(0);
    let mut ws = Workspace::new(body.name, session_id);
    ws.cwd = body.cwd;
    ws.icon = body.icon;
    let ws = ctx.db.upsert_workspace(&ws).await?;

    let event_payload = serde_json::json!({ "workspace_id": ws.id, "name": ws.name });
    ctx.addon_manager.fire_app_event("workspace_created", &event_payload).await;
    ctx.broadcast_event("workspace_created", &event_payload);

    Ok((StatusCode::CREATED, Json(ApiResponse { data: ws })))
}

async fn get_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<Json<ApiResponse<Workspace>>> {
    let ws = ctx.db.get_workspace(id).await?
        .ok_or_else(|| not_found("workspace not found"))?;
    Ok(Json(ApiResponse { data: ws }))
}

async fn update_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    Json(body): Json<UpdateWorkspaceBody>,
) -> Result<Json<ApiResponse<Workspace>>> {
    let original = ctx.db.get_workspace(id).await?
        .ok_or_else(|| not_found("workspace not found"))?;

    let mut ws = original.clone();
    if let Some(name) = body.name { ws.name = name; }
    if let Some(cwd) = body.cwd { ws.cwd = Some(cwd); }
    if let Some(icon) = body.icon { ws.icon = Some(icon); }
    if let Some(pinned) = body.pinned { ws.pinned = pinned; }
    if let Some(active_env) = body.active_environment_id { ws.active_environment_id = Some(active_env); }

    let ws = ctx.db.upsert_workspace(&ws).await?;

    let event_payload = serde_json::json!({ "workspace_id": ws.id, "name": ws.name });
    ctx.addon_manager.fire_app_event("workspace_updated", &event_payload).await;
    ctx.broadcast_event("workspace_updated", &event_payload);

    Ok(Json(ApiResponse { data: ws }))
}

async fn delete_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.delete_workspace(id).await?;

    let event_payload = serde_json::json!({ "workspace_id": id });
    ctx.addon_manager.fire_app_event("workspace_deleted", &event_payload).await;
    ctx.broadcast_event("workspace_deleted", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}
