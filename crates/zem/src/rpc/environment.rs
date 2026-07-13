use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::routing::{delete, get};
use axum::{Json, Router};

use super::api_types::{ApiResponse, CreateEnvironmentBody, ListResponse};
use super::context::AppContext;
use super::helpers::Result;

use crate::db::Environment;

pub fn router() -> Router<()> {
    Router::new()
        .route("/by-workspace/{workspace_id}", get(list_environments).post(create_environment))
        .route("/{id}", delete(delete_environment))
}

#[utoipa::path(get, path = "/api/environments/by-workspace/{workspace_id}", tag = "environments",
    responses((status = 200, body = ApiResponse<ListResponse<Environment>>))
)]
async fn list_environments(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<ListResponse<Environment>>>> {
    let envs = ctx.db.list_environments(workspace_id).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: envs } }))
}

#[utoipa::path(post, path = "/api/environments/by-workspace/{workspace_id}", tag = "environments",
    request_body = CreateEnvironmentBody,
    responses((status = 201, body = ApiResponse<Environment>))
)]
async fn create_environment(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
    Json(body): Json<CreateEnvironmentBody>,
) -> Result<(StatusCode, Json<ApiResponse<Environment>>)> {
    let env = ctx.db.create_environment(workspace_id, &body.name).await?;

    let event_payload = serde_json::json!({ "environment_id": env.id, "workspace_id": workspace_id });
    ctx.addon_manager.fire_app_event("environment_created", &event_payload).await;
    ctx.broadcast_event("environment_created", &event_payload);

    Ok((StatusCode::CREATED, Json(ApiResponse { data: env })))
}

#[utoipa::path(delete, path = "/api/environments/{id}", tag = "environments",
    responses((status = 204), (status = 404))
)]
async fn delete_environment(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.delete_environment(id).await?;

    let event_payload = serde_json::json!({ "environment_id": id });
    ctx.addon_manager.fire_app_event("environment_deleted", &event_payload).await;
    ctx.broadcast_event("environment_deleted", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}
