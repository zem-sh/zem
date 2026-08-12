use axum::extract::{Extension, Path};
use axum::http::{header, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;

use super::api_types::*;
use super::context::AppContext;
use super::helpers::Result;
use super::middleware::AuthUser;
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_extensions))
        .route("/install", post(install_extension))
        .route("/{id}", delete(uninstall_extension))
        .route("/{id}/manifest", get(get_extension_manifest))
        .route("/{id}/{*file}", get(serve_extension_file))
}

#[derive(Deserialize)]
pub struct InstallExtensionBody {
    pub source: String,
}

pub async fn list_extensions(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let extensions = ctx.extension_manager.list();
    let result: Vec<serde_json::Value> = extensions
        .into_iter()
        .map(|e| {
            serde_json::json!({
                "id": e.id,
                "name": e.name,
                "version": e.version,
                "description": e.description,
                "author": e.author,
                "source": e.source,
                "installed_at": e.installed_at,
                "panes": e.panes,
            })
        })
        .collect();

    Ok(Json(ApiResponse {
        data: serde_json::json!(result),
    }))
}

pub async fn get_extension_manifest(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let manifest_path = std::path::PathBuf::from(&id).join("pane-manifest.toml");
    let manifest_str = String::from_utf8(
        ctx.extension_manager
            .get_file(&id, manifest_path.to_str().unwrap_or("pane-manifest.toml"))
            .map_err(|_| super::helpers::not_found("Extension not found"))?,
    )
    .map_err(|_| super::helpers::internal_error("Invalid manifest encoding"))?;

    Ok(Json(ApiResponse {
        data: serde_json::json!({ "manifest": manifest_str }),
    }))
}

pub async fn serve_extension_file(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((id, file)): Path<(String, String)>,
) -> impl IntoResponse {
    match ctx.extension_manager.get_file(&id, &file) {
        Ok(data) => {
            let content_type = if file.ends_with(".js") {
                "application/javascript"
            } else if file.ends_with(".css") {
                "text/css"
            } else if file.ends_with(".toml") {
                "text/plain; charset=utf-8"
            } else if file.ends_with(".json") {
                "application/json"
            } else if file.ends_with(".wasm") {
                "application/wasm"
            } else if file.ends_with(".ttf") {
                "font/ttf"
            } else if file.ends_with(".otf") {
                "font/otf"
            } else if file.ends_with(".woff2") {
                "font/woff2"
            } else if file.ends_with(".svg") {
                "image/svg+xml"
            } else if file.ends_with(".png") {
                "image/png"
            } else {
                "application/octet-stream"
            };

            (StatusCode::OK, [(header::CONTENT_TYPE, content_type)], data).into_response()
        }
        Err(_) => (
            StatusCode::NOT_FOUND,
            [(header::CONTENT_TYPE, "text/plain")],
            b"Extension file not found".to_vec(),
        )
            .into_response(),
    }
}

pub async fn install_extension(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<InstallExtensionBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(super::helpers::forbidden(
            "Only admins can install extensions",
        ));
    }

    let extension = ctx.extension_manager.install(&body.source).await?;

    ctx.broadcast_event(
        "extension_list_changed",
        &serde_json::json!({
            "action": "installed",
            "id": extension.id,
        }),
        None,
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!(extension),
    }))
}

pub async fn uninstall_extension(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<String>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(super::helpers::forbidden(
            "Only admins can uninstall extensions",
        ));
    }

    ctx.extension_manager.uninstall(&id)?;

    ctx.broadcast_event(
        "extension_list_changed",
        &serde_json::json!({
            "action": "uninstalled",
            "id": id,
        }),
        None,
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!({ "success": true }),
    }))
}
