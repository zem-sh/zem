use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{delete, get};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{ApiResponse, CreateEnvironmentBody, ListResponse};
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{get_workspace_id_for_project, Result};
use super::middleware::AuthUser;

use crate::db::Environment;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_environments).post(create_environment))
        .route("/{id}", delete(delete_environment))
}

#[derive(Deserialize, IntoParams)]
pub struct EnvironmentQuery {
    pid: Option<i32>,
}

#[utoipa::path(get, path = "/api/environment", tag = "environments",
    params(("pid" = Option<i32>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Environment>>))
)]
pub async fn list_environments(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<EnvironmentQuery>,
) -> Result<Json<ApiResponse<ListResponse<Environment>>>> {
    let pid = params.pid.unwrap_or(0);
    let envs = ctx.db.list_environments(pid).await?;
    Ok(Json(ApiResponse {
        data: ListResponse { items: envs },
    }))
}

#[utoipa::path(post, path = "/api/environment", tag = "environments",
    params(("pid" = Option<i32>, Query)),
    request_body = CreateEnvironmentBody,
    responses((status = 201, body = ApiResponse<Environment>))
)]
pub async fn create_environment(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<EnvironmentQuery>,
    auth: AuthUser,
    Json(body): Json<CreateEnvironmentBody>,
) -> Result<(StatusCode, Json<ApiResponse<Environment>>)> {
    let pid = params.pid.unwrap_or(0);
    let ws_id = get_workspace_id_for_project(&ctx.db, pid).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }
    let env = ctx.db.create_environment(pid, &body.name).await?;
    let ws_id = get_workspace_id_for_project(&ctx.db, pid).await;

    let event_payload =
        serde_json::json!({ "environment_id": env.id, "project_id": pid, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("environment_created", &event_payload)
        .await;
    ctx.broadcast_event("environment_created", &event_payload, ws_id);

    tracing::info!(
        environment_id = env.id,
        project_id = pid,
        name = %env.name,
        user = %auth.username,
        "environment created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: env })))
}

#[utoipa::path(delete, path = "/api/environment/{id}", tag = "environments",
    responses((status = 204), (status = 404))
)]
pub async fn delete_environment(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    _auth: AuthUser,
) -> Result<StatusCode> {
    ctx.db.delete_environment(id).await?;

    let event_payload = serde_json::json!({ "environment_id": id });
    ctx.addon_manager
        .fire_app_event("environment_deleted", &event_payload)
        .await;
    ctx.broadcast_event("environment_deleted", &event_payload, None);

    tracing::info!(
        environment_id = id,
        user = %_auth.username,
        "environment deleted"
    );

    Ok(StatusCode::NO_CONTENT)
}
