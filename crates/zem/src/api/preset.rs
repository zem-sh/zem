use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::routing::{get, post, delete};
use axum::{Json, Router};
use serde::Deserialize;
use utoipa::ToSchema;

use super::api_types::*;
use super::context::AppContext;
use super::helpers::{Result, forbidden};
use super::middleware::AuthUser;
use crate::commands::get_data_dir;
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_presets))
        .route("/load", post(load_preset))
        .route("/{name}", delete(delete_preset))
}

#[derive(Deserialize, ToSchema)]
pub struct LoadPresetBody {
    pub name: String,
}

#[utoipa::path(get, path = "/api/preset", tag = "presets",
    responses((status = 200, body = ApiResponse<Vec<String>>))
)]
pub async fn list_presets() -> Result<Json<ApiResponse<Vec<String>>>> {
    let data_dir = get_data_dir(None);
    let presets = crate::preset::list_presets(&data_dir)
        .map_err(|e| super::helpers::internal_error(format!("Failed to list presets: {}", e)))?;
    
    Ok(Json(ApiResponse { data: presets }))
}

#[utoipa::path(post, path = "/api/preset/load", tag = "presets",
    request_body = LoadPresetBody,
    responses((status = 200), (status = 400))
)]
pub async fn load_preset(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<LoadPresetBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to load presets"));
    }

    let data_dir = get_data_dir(None);
    let preset = crate::preset::load_preset_file(&data_dir, &body.name)
        .map_err(|e| super::helpers::bad_request(format!("Failed to load preset: {}", e)))?;
    
    let workspace_id = crate::preset::load_preset(&ctx.db, &preset).await
        .map_err(|e| super::helpers::internal_error(format!("Failed to apply preset: {}", e)))?;
    
    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "workspace_id": workspace_id,
        }),
    }))
}

#[utoipa::path(delete, path = "/api/preset/{name}", tag = "presets",
    responses((status = 200), (status = 400))
)]
pub async fn delete_preset(
    Path(name): Path<String>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to delete presets"));
    }

    let data_dir = get_data_dir(None);
    crate::preset::delete_preset(&data_dir, &name)
        .map_err(|e| super::helpers::bad_request(format!("Failed to delete preset: {}", e)))?;
    
    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "deleted": true,
        }),
    }))
}
