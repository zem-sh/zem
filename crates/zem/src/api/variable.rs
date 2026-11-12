use axum::extract::{Extension, Query};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{validate_name, ApiResponse, ListResponse, SetVariableBody, MAX_VALUE_LEN};
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{bad_request, get_workspace_id_for_project, not_found, Result};
use super::middleware::AuthUser;

use crate::types::Variable;

pub fn router() -> Router<()> {
    Router::new()
        .route(
            "/",
            get(list_variables)
                .put(set_variable)
                .delete(remove_variable),
        )
        .route("/resolve", get(resolve_variables))
}

#[derive(Deserialize, IntoParams)]
pub struct VarQuery {
    pid: Option<i32>,
    key: Option<String>,
    environment: Option<String>,
}

#[utoipa::path(get, path = "/api/variable", tag = "variables",
    params(("pid" = Option<i32>, Query), ("key" = Option<String>, Query), ("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Variable>>))
)]
pub async fn list_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<VarQuery>,
) -> Result<Json<ApiResponse<ListResponse<Variable>>>> {
    let pid = params.pid.unwrap_or(0);
    let env = params.environment.as_deref().unwrap_or("development");

    if let Some(key) = &params.key {
        let var = ctx
            .db
            .get_variable(pid, env, key)
            .await?
            .ok_or_else(|| not_found("variable not found"))?;
        Ok(Json(ApiResponse {
            data: ListResponse { items: vec![var] },
        }))
    } else {
        let vars = ctx
            .db
            .list_variables(pid, params.environment.as_deref())
            .await?;
        Ok(Json(ApiResponse {
            data: ListResponse { items: vars },
        }))
    }
}

#[utoipa::path(get, path = "/api/variable/resolve", tag = "variables",
    params(("pid" = Option<i32>, Query), ("environment" = Option<String>, Query)),
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn resolve_variables(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<VarQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let pid = params.pid.unwrap_or(0);
    let vars = ctx
        .db
        .resolve_variable(pid, params.environment.as_deref().unwrap_or("development"))
        .await?;
    Ok(Json(ApiResponse {
        data: serde_json::to_value(vars)?,
    }))
}

#[utoipa::path(put, path = "/api/variable", tag = "variables",
    request_body = SetVariableBody,
    responses((status = 200, body = ApiResponse<Variable>))
)]
pub async fn set_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<SetVariableBody>,
) -> Result<Json<ApiResponse<Variable>>> {
    validate_name(&body.key).map_err(bad_request)?;
    if body.value.len() > MAX_VALUE_LEN {
        return Err(bad_request(format!(
            "value exceeds maximum length of {}",
            MAX_VALUE_LEN
        )));
    }
    let ws_id = get_workspace_id_for_project(&ctx.db, body.project_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }
    let env = body
        .environment
        .unwrap_or_else(|| "development".to_string());
    let var = ctx
        .db
        .set_variable(body.project_id, &env, &body.key, &body.value)
        .await?;
    let ws_id = get_workspace_id_for_project(&ctx.db, body.project_id).await;

    let event_payload = serde_json::json!({ "project_id": body.project_id, "key": body.key, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("variable_updated", &event_payload)
        .await;
    ctx.broadcast_event("variable_updated", &event_payload, ws_id);

    tracing::info!(
        project_id = body.project_id,
        key = %body.key,
        environment = %env,
        user = %auth.username,
        "variable set"
    );

    Ok(Json(ApiResponse { data: var }))
}

#[utoipa::path(delete, path = "/api/variable", tag = "variables",
    params(("pid" = Option<i32>, Query), ("key" = Option<String>, Query), ("environment" = Option<String>, Query)),
    responses((status = 204), (status = 404))
)]
pub async fn remove_variable(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<VarQuery>,
    auth: AuthUser,
) -> Result<StatusCode> {
    let pid = params.pid.unwrap_or(0);
    let key = params.key.unwrap_or_default();
    let env = params.environment.as_deref().unwrap_or("development");

    let ws_id = get_workspace_id_for_project(&ctx.db, pid).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    ctx.db.remove_variable(pid, env, &key).await?;
    let ws_id = get_workspace_id_for_project(&ctx.db, pid).await;

    let event_payload = serde_json::json!({ "project_id": pid, "key": key, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("variable_deleted", &event_payload)
        .await;
    ctx.broadcast_event("variable_deleted", &event_payload, ws_id);

    tracing::info!(
        project_id = pid,
        key = %key,
        environment = %env,
        user = %auth.username,
        "variable removed"
    );

    Ok(StatusCode::NO_CONTENT)
}
