use axum::extract::{Extension, Path};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::ToSchema;

use super::api_types::*;
use super::context::AppContext;
use super::helpers::{bad_request, forbidden, Result};
use super::middleware::AuthUser;
use crate::commands::get_data_dir;
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_presets).post(create_preset))
        .route("/save", post(save_preset))
        .route("/load", post(load_preset))
        .route("/{name}", delete(delete_preset))
}

#[derive(Deserialize, ToSchema)]
pub struct LoadPresetBody {
    pub name: String,
}

#[derive(Deserialize, ToSchema)]
pub struct CreatePresetBody {
    pub name: String,
    pub content: String,
}

#[derive(Deserialize, ToSchema)]
pub struct SavePresetBody {
    pub name: String,
    /// Resource kind to save a preset from: workspace | project | tab | pane
    pub kind: String,
    pub ids: Vec<i32>,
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

#[utoipa::path(post, path = "/api/preset", tag = "presets",
    request_body = CreatePresetBody,
    responses((status = 200), (status = 400))
)]
pub async fn create_preset(
    auth: AuthUser,
    Json(body): Json<CreatePresetBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to create presets"));
    }

    let data_dir = get_data_dir(None);

    // Validate TOML content
    let _preset: crate::types::preset::Preset = toml::from_str(&body.content)
        .map_err(|e| super::helpers::bad_request(format!("Invalid TOML content: {}", e)))?;

    // Write the preset file
    let presets_dir = crate::constant::paths::get_presets_dir(&data_dir);
    std::fs::create_dir_all(&presets_dir).map_err(|e| {
        super::helpers::internal_error(format!("Failed to create presets directory: {}", e))
    })?;

    let path = presets_dir.join(format!("{}.toml", body.name));
    std::fs::write(&path, &body.content).map_err(|e| {
        super::helpers::internal_error(format!("Failed to write preset file: {}", e))
    })?;

    tracing::info!(
        name = %body.name,
        user = %auth.username,
        "preset created"
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "created": true,
            "name": body.name,
        }),
    }))
}

#[utoipa::path(post, path = "/api/preset/save", tag = "presets",
    request_body = SavePresetBody,
    responses((status = 200), (status = 400))
)]
pub async fn save_preset(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<SavePresetBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to create presets"));
    }
    if body.ids.is_empty() {
        return Err(bad_request("at least one resource id is required"));
    }

    let data_dir = get_data_dir(None);
    let path = match body.kind.as_str() {
        "workspace" => {
            crate::preset::save_workspace_preset(&ctx.db, &data_dir, &body.name, &body.ids).await
        }
        "project" => {
            crate::preset::save_project_preset(&ctx.db, &data_dir, &body.name, &body.ids).await
        }
        "tab" => crate::preset::save_tab_preset(&ctx.db, &data_dir, &body.name, &body.ids).await,
        "pane" => crate::preset::save_panes_preset(&ctx.db, &data_dir, &body.name, &body.ids).await,
        other => return Err(bad_request(format!("unknown preset kind '{}'", other))),
    }
    .map_err(|e| bad_request(format!("Failed to save preset: {}", e)))?;

    tracing::info!(
        name = %body.name,
        kind = %body.kind,
        ids = ?body.ids,
        user = %auth.username,
        "preset saved from resources"
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "created": true,
            "name": body.name,
            "path": path.to_string_lossy(),
        }),
    }))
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

    let workspace_id = crate::preset::load_preset(&ctx.db, &ctx.addon_manager, &preset)
        .await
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
