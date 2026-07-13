use std::sync::Arc;
use axum::extract::{Path, Query, Extension};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use utoipa::IntoParams;

use super::api_types::{ApiResponse, ListResponse, SetVariableBody};
use super::context::AppContext;
use super::helpers::{not_found, Result};

use crate::types::Variable;

pub fn router() -> Router<()> {
    Router::new()
        .route("/by-workspace/{workspace_id}", get(list_variables))
        .route("/by-workspace/{workspace_id}/resolve", get(resolve_variables))
        .route("/by-workspace/{workspace_id}/key/{key}", get(get_variable).put(set_variable).delete(remove_variable))
}

#[derive(Deserialize, IntoParams)]
struct VarQuery {
    environment: Option<String>,
}

#[utoipa::path(get, path = "/api/variables/by-workspace/{workspace_id}", tag = "variables",
    params(("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Variable>>))
)]
async fn list_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
    Query(params): Query<VarQuery>,
) -> Result<Json<ApiResponse<ListResponse<Variable>>>> {
    let vars = ctx.db.list_variables(workspace_id, params.environment.as_deref().unwrap_or("development")).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: vars } }))
}

#[utoipa::path(get, path = "/api/variables/by-workspace/{workspace_id}/resolve", tag = "variables",
    params(("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
async fn resolve_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
    Query(params): Query<VarQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let vars = ctx.db.resolve_variable(workspace_id, params.environment.as_deref().unwrap_or("development")).await?;
    Ok(Json(ApiResponse { data: serde_json::to_value(vars)? }))
}

#[utoipa::path(get, path = "/api/variables/by-workspace/{workspace_id}/key/{key}", tag = "variables",
    params(("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<Variable>), (status = 404))
)]
async fn get_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, key)): Path<(i32, String)>,
    Query(params): Query<VarQuery>,
) -> Result<Json<ApiResponse<Variable>>> {
    let var = ctx.db.get_variable(workspace_id, params.environment.as_deref().unwrap_or("development"), &key).await?
        .ok_or_else(|| not_found("variable not found"))?;
    Ok(Json(ApiResponse { data: var }))
}

#[utoipa::path(put, path = "/api/variables/by-workspace/{workspace_id}/key/{key}", tag = "variables",
    request_body = SetVariableBody,
    responses((status = 200, body = ApiResponse<Variable>))
)]
async fn set_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, key)): Path<(i32, String)>,
    Json(body): Json<SetVariableBody>,
) -> Result<Json<ApiResponse<Variable>>> {
    let env = body.environment.unwrap_or_else(|| "development".to_string());
    let var = ctx.db.set_variable(workspace_id, &env, &key, &body.value).await?;

    let event_payload = serde_json::json!({ "workspace_id": workspace_id, "key": key });
    ctx.addon_manager.fire_app_event("variable_updated", &event_payload).await;
    ctx.broadcast_event("variable_updated", &event_payload);

    Ok(Json(ApiResponse { data: var }))
}

#[utoipa::path(delete, path = "/api/variables/by-workspace/{workspace_id}/key/{key}", tag = "variables",
    params(("environment" = Option<String>, Query)),
    responses((status = 204), (status = 404))
)]
async fn remove_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((workspace_id, key)): Path<(i32, String)>,
    Query(params): Query<VarQuery>,
) -> Result<StatusCode> {
    ctx.db.remove_variable(workspace_id, params.environment.as_deref().unwrap_or("development"), &key).await?;

    let event_payload = serde_json::json!({ "workspace_id": workspace_id, "key": key });
    ctx.addon_manager.fire_app_event("variable_deleted", &event_payload).await;
    ctx.broadcast_event("variable_deleted", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}
