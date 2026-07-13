use std::sync::Arc;
use axum::extract::{Path, Extension};
use axum::http::StatusCode;
use axum::{Json, Router};
use axum::routing::{get, post};

use super::api_types::{ApiResponse, CreatePaneBody, ListResponse, UpdatePaneBody};
use super::context::AppContext;
use super::helpers::{not_found, Result};

use crate::constant::strings::PANE_KIND_TERMINAL;
use crate::types::{Pane, PaneStatus};

pub fn router() -> Router<()> {
    Router::new()
        .route("/by-tab/{tab_id}", get(list_panes_by_tab))
        .route("/by-workspace/{workspace_id}", get(list_panes_by_workspace))
        .route("/", post(create_pane))
        .route("/{id}", get(get_pane).put(update_pane).delete(delete_pane))
}

#[utoipa::path(get, path = "/api/panes/by-tab/{tab_id}", tag = "panes",
    responses((status = 200, body = ApiResponse<ListResponse<Pane>>))
)]
async fn list_panes_by_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
) -> Result<Json<ApiResponse<ListResponse<Pane>>>> {
    let panes = ctx.db.list_panes_by_tab(tab_id).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: panes } }))
}

#[utoipa::path(get, path = "/api/panes/by-workspace/{workspace_id}", tag = "panes",
    responses((status = 200, body = ApiResponse<ListResponse<Pane>>))
)]
async fn list_panes_by_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<ListResponse<Pane>>>> {
    let panes = ctx.db.list_panes(workspace_id).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: panes } }))
}

#[utoipa::path(post, path = "/api/panes", tag = "panes",
    request_body = CreatePaneBody,
    responses((status = 201, body = ApiResponse<Pane>))
)]
async fn create_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<CreatePaneBody>,
) -> Result<(StatusCode, Json<ApiResponse<Pane>>)> {
    let mut pane = Pane::new(body.tab_id, body.kind, body.name);
    pane.tab_id = body.tab_id;
    pane.icon = body.icon;
    pane.description = body.description;
    pane.cwd = body.cwd;
    pane.width = body.width;
    pane.height = body.height;
    pane.column_idx = body.column_idx.unwrap_or(0);
    pane.row_idx = body.row_idx.unwrap_or(0);
    pane.position = body.position.unwrap_or(0);
    pane.collection = body.collection;
    if let Some(extra_str) = &body.extra {
        if let Ok(extra_val) = serde_json::from_str(extra_str) {
            pane.extra = extra_val;
        }
    }

    let pane = ctx.db.upsert_pane(&pane).await?;

    let event_payload = serde_json::json!({
        "pane_id": pane.id, "tab_id": pane.tab_id, "kind": pane.kind, "name": pane.name,
    });
    ctx.addon_manager.fire_app_event("pane_created", &event_payload).await;
    ctx.broadcast_event("pane_created", &event_payload);

    Ok((StatusCode::CREATED, Json(ApiResponse { data: pane })))
}

#[utoipa::path(get, path = "/api/panes/{id}", tag = "panes",
    responses((status = 200, body = ApiResponse<Pane>), (status = 404))
)]
async fn get_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<Json<ApiResponse<Pane>>> {
    let pane = ctx.db.get_pane(id).await?
        .ok_or_else(|| not_found("pane not found"))?;
    Ok(Json(ApiResponse { data: pane }))
}

#[utoipa::path(put, path = "/api/panes/{id}", tag = "panes",
    request_body = UpdatePaneBody,
    responses((status = 200, body = ApiResponse<Pane>), (status = 404))
)]
async fn update_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    Json(body): Json<UpdatePaneBody>,
) -> Result<Json<ApiResponse<Pane>>> {
    let original = ctx.db.get_pane(id).await?
        .ok_or_else(|| not_found("pane not found"))?;

    let mut pane = original.clone();
    if let Some(name) = body.name { pane.name = name; }
    if let Some(icon) = body.icon { pane.icon = Some(icon); }
    if let Some(desc) = body.description { pane.description = Some(desc); }
    if let Some(cwd) = body.cwd { pane.cwd = Some(cwd); }
    if let Some(status) = body.status {
        pane.status = match status.as_str() {
            "running" => PaneStatus::Running,
            "error" => PaneStatus::Error,
            "success" => PaneStatus::Success,
            _ => PaneStatus::Idle,
        };
    }
    if let Some(w) = body.width { pane.width = Some(w); }
    if let Some(h) = body.height { pane.height = Some(h); }
    if let Some(p) = body.position { pane.position = p; }
    if let Some(c) = body.column_idx { pane.column_idx = c; }
    if let Some(r) = body.row_idx { pane.row_idx = r; }
    if let Some(extra_str) = body.extra {
        if let Ok(extra) = serde_json::from_str(&extra_str) { pane.extra = extra; }
    }
    if let Some(collection) = body.collection { pane.collection = Some(collection); }

    let pane = ctx.db.upsert_pane(&pane).await?;

    let event_payload = serde_json::json!({
        "pane_id": pane.id, "tab_id": pane.tab_id, "kind": pane.kind, "name": pane.name,
    });
    ctx.addon_manager.fire_app_event("pane_updated", &event_payload).await;
    ctx.broadcast_event("pane_updated", &event_payload);

    Ok(Json(ApiResponse { data: pane }))
}

#[utoipa::path(delete, path = "/api/panes/{id}", tag = "panes",
    responses((status = 204), (status = 404))
)]
async fn delete_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    let pane_kind = match ctx.db.get_pane(id).await {
        Ok(Some(pane)) => pane.kind,
        _ => PANE_KIND_TERMINAL.to_string(),
    };

    let _ = ctx.addon_manager.on_destroy(&pane_kind, id, "user").await;
    ctx.db.delete_pane(id).await?;

    let event_payload = serde_json::json!({ "pane_id": id });
    ctx.addon_manager.fire_app_event("pane_deleted", &event_payload).await;
    ctx.broadcast_event("pane_deleted", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}
