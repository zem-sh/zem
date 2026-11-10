use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::{IntoParams, ToSchema};

use super::api_types::{ApiResponse, CreateTabBody, ListResponse, UpdateTabBody};
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{bad_request, get_workspace_id_for_project, get_workspace_id_for_tab, not_found, Result};
use super::middleware::AuthUser;

use crate::types::Tab;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_tabs).post(create_tab))
        .route("/{id}", put(update_tab).delete(delete_tab))
        .route("/{id}/clone", post(clone_tab))
        .route("/{id}/focused-pane", put(set_focused_pane))
}

#[derive(Deserialize, IntoParams)]
pub struct TabQuery {
    pid: Option<i32>,
}

#[utoipa::path(get, path = "/api/tab", tag = "tabs",
    params(("pid" = Option<i32>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Tab>>))
)]
pub async fn list_tabs(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<TabQuery>,
) -> Result<Json<ApiResponse<ListResponse<Tab>>>> {
    let pid = params.pid.unwrap_or(0);
    let tabs = ctx.db.list_tabs(pid).await?;
    Ok(Json(ApiResponse {
        data: ListResponse { items: tabs },
    }))
}

#[utoipa::path(post, path = "/api/tab", tag = "tabs",
    request_body = CreateTabBody,
    responses((status = 201, body = ApiResponse<Tab>))
)]
pub async fn create_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateTabBody>,
) -> Result<(StatusCode, Json<ApiResponse<Tab>>)> {
    let ws_id = get_workspace_id_for_project(&ctx.db, body.project_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }
    let tab = ctx
        .db
        .create_tab(body.project_id, &body.name, body.icon.as_deref())
        .await?;
    let ws_id = get_workspace_id_for_project(&ctx.db, tab.project_id).await;

    let event_payload = serde_json::json!({ "tab_id": tab.id, "project_id": tab.project_id, "name": tab.name, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("tab_created", &event_payload)
        .await;
    ctx.broadcast_event("tab_created", &event_payload, ws_id);

    tracing::info!(
        tab_id = tab.id,
        project_id = tab.project_id,
        name = %tab.name,
        user = %auth.username,
        "tab created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: tab })))
}

#[derive(Deserialize, ToSchema)]
pub struct SetFocusedPaneRequest {
    pub pane_id: i32,
}

/// Persist the pane a tab has focused. Focus lives on the tab so switching
/// tabs restores the pane the user left it on.
#[utoipa::path(put, path = "/api/tab/{id}/focused-pane", tag = "tabs",
    request_body = SetFocusedPaneRequest,
    responses((status = 200), (status = 400), (status = 404))
)]
pub async fn set_focused_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<SetFocusedPaneRequest>,
) -> Result<StatusCode> {
    let tab = ctx
        .db
        .get_tab(id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    let ws_id = get_workspace_id_for_project(&ctx.db, tab.project_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }
    let pane = ctx
        .db
        .get_pane(body.pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    if pane.tab_id != id {
        return Err(bad_request("pane does not belong to tab"));
    }
    ctx.db.set_focused_pane(id, Some(body.pane_id)).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(put, path = "/api/tab/{id}", tag = "tabs",
    request_body = UpdateTabBody,
    responses((status = 200, body = ApiResponse<Tab>), (status = 404))
)]
pub async fn update_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<UpdateTabBody>,
) -> Result<Json<ApiResponse<Tab>>> {
    let original = ctx
        .db
        .get_tab(id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    let ws_id = get_workspace_id_for_project(&ctx.db, original.project_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    let mut tab = original.clone();
    if let Some(name) = body.name {
        tab.name = name;
    }
    if let Some(icon) = body.icon {
        tab.icon = Some(icon);
    }
    if let Some(pos) = body.position {
        tab.position = pos;
    }
    if let Some(pinned) = body.pinned {
        tab.pinned = pinned;
    }

    let tab = ctx
        .db
        .update_tab(
            id,
            Some(&tab.name),
            tab.icon.as_deref(),
            Some(tab.position),
            Some(tab.pinned),
        )
        .await?;
    let ws_id = get_workspace_id_for_project(&ctx.db, tab.project_id).await;

    let event_payload =
        serde_json::json!({ "tab_id": tab.id, "name": tab.name, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("tab_updated", &event_payload)
        .await;
    ctx.broadcast_event("tab_updated", &event_payload, ws_id);

    Ok(Json(ApiResponse { data: tab }))
}

#[utoipa::path(delete, path = "/api/tab/{id}", tag = "tabs",
    responses((status = 204), (status = 404))
)]
pub async fn delete_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    let ws_id = get_workspace_id_for_tab(&ctx.db, id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }
    ctx.db.delete_tab(id).await?;

    let event_payload = serde_json::json!({ "tab_id": id, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("tab_deleted", &event_payload)
        .await;
    ctx.broadcast_event("tab_deleted", &event_payload, ws_id);

    tracing::info!(
        tab_id = id,
        user = %auth.username,
        "tab deleted"
    );

    Ok(StatusCode::NO_CONTENT)
}

/// Clone a tab into the same project (duplicate its layout and panes).
#[utoipa::path(post, path = "/api/tab/{id}/clone", tag = "tabs",
    responses((status = 201, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn clone_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    let tab = ctx
        .db
        .get_tab(id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    let ws_id = get_workspace_id_for_project(&ctx.db, tab.project_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    let new_id = crate::commands::clone::clone_tab_by_id(&ctx.db, &ctx.addon_manager, id)
        .await
        .map_err(|e| super::helpers::internal_error(format!("Failed to clone tab: {}", e)))?;

    let new_tab = ctx
        .db
        .get_tab(new_id)
        .await?
        .ok_or_else(|| not_found("cloned tab not found"))?;

    let event_payload = serde_json::json!({
        "tab_id": new_tab.id, "project_id": new_tab.project_id, "name": new_tab.name, "workspace_id": ws_id,
    });
    ctx.addon_manager
        .fire_app_event("tab_created", &event_payload)
        .await;
    ctx.broadcast_event("tab_created", &event_payload, ws_id);

    tracing::info!(
        tab_id = new_tab.id,
        cloned_from = id,
        project_id = new_tab.project_id,
        name = %new_tab.name,
        user = %auth.username,
        "tab cloned"
    );

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({ "id": new_id }),
        }),
    ))
}
