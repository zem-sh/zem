use std::sync::Arc;
use axum::extract::Extension;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};

use super::api_types::{ApiResponse, SetFocusBody};
use super::context::AppContext;
use super::helpers::Result;

pub fn router() -> Router<()> {
    Router::new()
        .route("/info", get(get_user_info))
        .route("/focus", post(set_focus))
}

#[utoipa::path(get, path = "/api/user/info", tag = "user",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
async fn get_user_info(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let users = ctx.db.list_users().await.unwrap_or_default();
    let user = users.first();
    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "uuid": user.map(|u| u.uuid.as_str()).unwrap_or(""),
            "username": user.map(|u| u.username.as_str()).unwrap_or(""),
            "active_session_id": user.and_then(|u| u.active_session_id),
        }),
    }))
}

#[utoipa::path(post, path = "/api/user/focus", tag = "user",
    request_body = SetFocusBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
async fn set_focus(
    Extension(_ctx): Extension<Arc<AppContext>>,
    Json(_body): Json<SetFocusBody>,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    Ok((StatusCode::OK, Json(ApiResponse { data: serde_json::json!({"ok": true}) })))
}
