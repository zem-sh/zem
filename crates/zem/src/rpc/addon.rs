use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::routing::{get, post, put};
use axum::{Json, Router};

use super::api_types::*;
use super::context::AppContext;
use super::helpers::Result;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_addons))
        .route("/{addon_id}/commands/{command}", post(execute_addon_command))
        .route("/{addon_id}/status", put(update_addon_status))
}

#[utoipa::path(get, path = "/api/addons", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
async fn list_addons(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let addons = ctx.addon_manager.list_addons().await;
    let result: Vec<serde_json::Value> = addons.into_iter().map(|a| {
        serde_json::json!({
            "id": a.id,
            "name": a.name,
            "version": a.version,
            "description": a.description,
            "author": a.author,
            "commands": a.commands.into_iter().map(|c| serde_json::json!({
                "name": c.name,
                "description": c.description,
                "pane": c.pane,
                "title": c.title,
                "icon": c.icon,
                "options": c.options.into_iter().map(|o| serde_json::json!({
                    "name": o.name,
                    "label": o.label,
                    "type": o.r#type,
                    "default_value": o.default_value,
                    "choices": o.choices.into_iter().map(|ch| serde_json::json!({
                        "value": ch.value,
                        "label": ch.label,
                    })).collect::<Vec<_>>(),
                })).collect::<Vec<_>>(),
            })).collect::<Vec<_>>(),
            "collections": a.collections.into_iter().map(|(id, name)| serde_json::json!({
                "id": id, "name": name,
            })).collect::<Vec<_>>(),
            "panes": a.panes,
            "events": a.events.into_iter().map(|e| serde_json::json!({
                "type": e.event_type,
            })).collect::<Vec<_>>(),
            "statuses": a.statuses.into_iter().map(|s| {
                let badge = s.badge.map(|b| serde_json::json!({
                    "value": b.value, "color": b.color,
                }));
                serde_json::json!({
                    "id": s.id,
                    "action": s.action,
                    "view": s.view.into_iter().map(|e| serde_json::json!({
                        "type": e.element_type, "value": e.value, "color": e.color,
                    })).collect::<Vec<_>>(),
                    "options_json": s.options_json,
                    "badge": badge,
                })
            }).collect::<Vec<_>>(),
        })
    }).collect();

    Ok(Json(ApiResponse { data: serde_json::json!(result) }))
}

#[utoipa::path(post, path = "/api/addons/{addon_id}/commands/{command}", tag = "addons",
    request_body = ExecuteAddonCommandBody,
    responses((status = 200, body = ApiResponse<ExecuteAddonCommandResponse>))
)]
async fn execute_addon_command(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, command)): Path<(String, String)>,
    Json(body): Json<ExecuteAddonCommandBody>,
) -> Result<Json<ApiResponse<ExecuteAddonCommandResponse>>> {
    let pane_id = body.pane_id.unwrap_or(0);
    let result = ctx.addon_manager.execute_addon_command(
        &addon_id,
        &command,
        body.params.unwrap_or_default().as_bytes(),
        body.pane.as_deref(),
        if pane_id == 0 { None } else { Some(pane_id) },
    ).await?;

    let is_final = result.get("is_final").and_then(|v| v.as_bool()).unwrap_or(true);
    let payload_str = result.get("payload").and_then(|v| v.as_str()).unwrap_or("");
    let error = result.get("error").and_then(|v| v.as_str()).unwrap_or("");

    let payload = if payload_str.is_empty() {
        String::new()
    } else {
        use base64::Engine;
        let decoded = base64::engine::general_purpose::STANDARD.decode(payload_str).unwrap_or_default();
        String::from_utf8_lossy(&decoded).to_string()
    };

    Ok(Json(ApiResponse {
        data: ExecuteAddonCommandResponse {
            is_final,
            result: payload,
            error: error.to_string(),
        },
    }))
}

#[utoipa::path(put, path = "/api/addons/{addon_id}/status", tag = "addons",
    request_body = UpdateAddonStatusBody,
    responses((status = 200), (status = 404))
)]
async fn update_addon_status(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
    Json(body): Json<UpdateAddonStatusBody>,
) -> Result<axum::http::StatusCode> {
    let view: Vec<crate::addon_manager::StatusElement> = body.view.into_iter().map(|e| {
        crate::addon_manager::StatusElement {
            element_type: e.element_type,
            value: e.value,
            color: e.color,
        }
    }).collect();

    ctx.addon_manager.update_status(
        &addon_id, &body.status_id, view, &body.options_json.unwrap_or_default(),
    ).await?;

    Ok(axum::http::StatusCode::OK)
}
