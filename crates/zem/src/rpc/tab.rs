use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::{Json, Router};
use axum::routing::{get, post, put};

use super::api_types::{ApiResponse, CreateTabBody, ListResponse, UpdateTabBody};
use super::context::AppContext;
use super::helpers::{not_found, Result};

use crate::types::Tab;

pub fn router() -> Router<()> {
    Router::new()
        .route("/by-workspace/{workspace_id}", get(list_tabs))
        .route("/", post(create_tab))
        .route("/{id}", put(update_tab).delete(delete_tab))
}

#[utoipa::path(get, path = "/api/tabs/by-workspace/{workspace_id}", tag = "tabs",
    responses((status = 200, body = ApiResponse<ListResponse<Tab>>))
)]
async fn list_tabs(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<ListResponse<Tab>>>> {
    let tabs = ctx.db.list_tabs(workspace_id).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: tabs } }))
}

#[utoipa::path(post, path = "/api/tabs", tag = "tabs",
    request_body = CreateTabBody,
    responses((status = 201, body = ApiResponse<Tab>))
)]
async fn create_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<CreateTabBody>,
) -> Result<(StatusCode, Json<ApiResponse<Tab>>)> {
    let tab = ctx.db.create_tab(body.workspace_id, &body.name, body.icon.as_deref()).await?;

    let event_payload = serde_json::json!({ "tab_id": tab.id, "workspace_id": tab.workspace_id, "name": tab.name });
    ctx.addon_manager.fire_app_event("tab_created", &event_payload).await;
    ctx.broadcast_event("tab_created", &event_payload);

    Ok((StatusCode::CREATED, Json(ApiResponse { data: tab })))
}

#[utoipa::path(put, path = "/api/tabs/{id}", tag = "tabs",
    request_body = UpdateTabBody,
    responses((status = 200, body = ApiResponse<Tab>), (status = 404))
)]
async fn update_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    Json(body): Json<UpdateTabBody>,
) -> Result<Json<ApiResponse<Tab>>> {
    let original = ctx.db.get_tab(id).await?
        .ok_or_else(|| not_found("tab not found"))?;

    let mut tab = original.clone();
    if let Some(name) = body.name { tab.name = name; }
    if let Some(icon) = body.icon { tab.icon = Some(icon); }
    if let Some(pos) = body.position { tab.position = pos; }
    if let Some(pinned) = body.pinned { tab.pinned = pinned; }

    let tab = ctx.db.update_tab(id, Some(&tab.name), tab.icon.as_deref(), Some(tab.position), Some(tab.pinned)).await?;

    let event_payload = serde_json::json!({ "tab_id": tab.id, "name": tab.name });
    ctx.addon_manager.fire_app_event("tab_updated", &event_payload).await;
    ctx.broadcast_event("tab_updated", &event_payload);

    Ok(Json(ApiResponse { data: tab }))
}

#[utoipa::path(delete, path = "/api/tabs/{id}", tag = "tabs",
    responses((status = 204), (status = 404))
)]
async fn delete_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.delete_tab(id).await?;

    let event_payload = serde_json::json!({ "tab_id": id });
    ctx.addon_manager.fire_app_event("tab_deleted", &event_payload).await;
    ctx.broadcast_event("tab_deleted", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}
