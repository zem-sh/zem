use axum::extract::Extension;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use std::sync::Arc;

use super::api_types::{ApiResponse, SetFocusBody};
use super::context::AppContext;
use super::helpers::{not_found, Result};
use super::middleware::AuthUser;

pub fn router() -> Router<()> {
    Router::new()
        .route("/info", get(get_user_info))
        .route("/focus", post(set_focus))
}

#[utoipa::path(get, path = "/api/user/info", tag = "user",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_user_info(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let user = ctx
        .db
        .get_user(&auth.uuid)
        .await?
        .ok_or_else(|| not_found("User not found"))?;

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "uuid": user.uuid,
            "username": user.username,
            "role": user.role.as_str(),
        }),
    }))
}

#[utoipa::path(post, path = "/api/user/focus", tag = "user",
    request_body = SetFocusBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn set_focus(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<SetFocusBody>,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    let payload = serde_json::json!({
        "focused_project_id": body.focused_project_id,
        "focused_tab_id": body.focused_tab_id,
        "focused_pane_id": body.focused_pane_id,
    });
    ctx.broadcast_event("focus_changed", &payload, None);
    Ok((
        StatusCode::OK,
        Json(ApiResponse {
            data: serde_json::json!({"ok": true}),
        }),
    ))
}
