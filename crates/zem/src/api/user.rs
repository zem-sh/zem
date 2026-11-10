use axum::extract::Extension;
use axum::routing::get;
use axum::{Json, Router};
use std::sync::Arc;

use super::api_types::ApiResponse;
use super::context::AppContext;
use super::helpers::{not_found, Result};
use super::middleware::AuthUser;

pub fn router() -> Router<()> {
    Router::new().route("/info", get(get_user_info))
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
