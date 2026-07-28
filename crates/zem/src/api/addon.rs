use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::routing::{get, post, put};
use axum::{Json, Router};

use super::api_types::*;
use super::context::AppContext;
use super::helpers::{Result, forbidden};
use super::middleware::AuthUser;
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_addons))
        .route("/install", post(install_addon))
        .route("/statuses", get(get_all_statuses))
        .route(
            "/ui-settings",
            get(get_global_ui_settings).put(update_global_ui_settings),
        )
        .route("/ui-settings/{workspace_id}", get(get_effective_ui_settings))
        .route(
            "/ui-settings/{workspace_id}/overrides",
            put(update_workspace_overrides),
        )
        .route(
            "/collection-settings",
            get(get_global_collection_settings).put(update_global_collection_settings),
        )
        .route("/collection-settings/{workspace_id}", get(get_effective_collection_settings))
        .route(
            "/collection-settings/{workspace_id}/overrides",
            put(update_workspace_collection_overrides),
        )
        .route("/{addon_id}", get(get_addon).delete(uninstall_addon))
        .route("/{addon_id}/manifest", get(get_addon_manifest))
        .route("/{addon_id}/update", post(update_addon))
        .route(
            "/{addon_id}/commands/{command}",
            post(execute_addon_command),
        )
        .route("/{addon_id}/status", put(update_addon_status))
        .route("/{addon_id}/statuses", get(get_addon_statuses))
        .route("/{addon_id}/statuses/{status_id}", get(get_addon_status))
        .route(
            "/{addon_id}/settings",
            get(get_addon_settings).put(update_addon_settings),
        )
}

#[utoipa::path(get, path = "/api/addon", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn list_addons(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let addons = ctx.addon_manager.list_addon_meta().await;
    let result: Vec<serde_json::Value> = addons.into_iter().map(|a| {
        serde_json::json!({
            "id": a.id,
            "name": a.name,
            "version": a.version,
            "description": a.description,
            "author": a.author,
        })
    }).collect();

    Ok(Json(ApiResponse { data: serde_json::json!(result) }))
}

pub async fn get_addon_manifest(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let manifest = ctx.addon_manager.get_addon_manifest(&addon_id).await
        .ok_or_else(|| super::helpers::not_found("Addon not found"))?;

    let result = serde_json::json!({
        "id": manifest.id,
        "name": manifest.name,
        "version": manifest.version,
        "description": manifest.description,
        "author": manifest.author,
        "commands": manifest.commands.into_iter().map(|c| serde_json::json!({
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
        "collections": manifest.collections.into_iter().map(|(id, name)| serde_json::json!({
            "id": id, "name": name,
        })).collect::<Vec<_>>(),
        "panes": manifest.panes,
        "events": manifest.events.into_iter().map(|e| serde_json::json!({
            "type": e.event_type,
        })).collect::<Vec<_>>(),
        "statuses": manifest.statuses.into_iter().map(|s| {
            let badge = s.badge.map(|b| serde_json::json!({
                "value": b.value, "color": b.color,
            }));
            let mut status_json = serde_json::json!({
                "id": s.id,
                "action": s.action,
                "view": s.view.into_iter().map(|e| serde_json::json!({
                    "type": e.element_type, "value": e.value, "color": e.color,
                })).collect::<Vec<_>>(),
                "options_json": s.options_json,
                "badge": badge,
            });
            if let Some(ui_action) = s.ui_action {
                status_json["ui_action"] = ui_action;
            }
            status_json
        }).collect::<Vec<_>>(),
        "config": manifest.config.into_iter().map(|f| {
            serde_json::json!({
                "name": f.name,
                "label": f.label,
                "type": f.field_type,
                "default": f.default_value,
                "description": f.description,
                "choices": f.choices.into_iter().map(|ch| serde_json::json!({
                    "value": ch.value, "label": ch.label,
                })).collect::<Vec<_>>(),
            })
        }).collect::<Vec<_>>(),
    });

    Ok(Json(ApiResponse { data: result }))
}

pub async fn get_addon_statuses(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let statuses = ctx.addon_manager.get_addon_statuses(&addon_id).await;
    let result: Vec<serde_json::Value> = statuses.into_iter().map(|s| {
        let badge = s.badge.map(|b| serde_json::json!({
            "value": b.value, "color": b.color,
        }));
        let mut status_json = serde_json::json!({
            "id": s.id,
            "action": s.action,
            "view": s.view.into_iter().map(|e| serde_json::json!({
                "type": e.element_type, "value": e.value, "color": e.color,
            })).collect::<Vec<_>>(),
            "options_json": s.options_json,
            "badge": badge,
        });
        if let Some(ui_action) = s.ui_action {
            status_json["ui_action"] = ui_action;
        }
        status_json
    }).collect();

    Ok(Json(ApiResponse { data: serde_json::json!(result) }))
}

pub async fn get_addon_status(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, status_id)): Path<(String, String)>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let status = ctx.addon_manager.get_addon_status(&addon_id, &status_id).await
        .ok_or_else(|| super::helpers::not_found("Status not found"))?;

    let badge = status.badge.map(|b| serde_json::json!({
        "value": b.value, "color": b.color,
    }));
    let mut status_json = serde_json::json!({
        "id": status.id,
        "action": status.action,
        "view": status.view.into_iter().map(|e| serde_json::json!({
            "type": e.element_type, "value": e.value, "color": e.color,
        })).collect::<Vec<_>>(),
        "options_json": status.options_json,
        "badge": badge,
    });
    if let Some(ui_action) = status.ui_action {
        status_json["ui_action"] = ui_action;
    }

    Ok(Json(ApiResponse { data: status_json }))
}

pub async fn get_all_statuses(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let all_statuses = ctx.addon_manager.get_all_statuses().await;
    let result: std::collections::BTreeMap<String, Vec<serde_json::Value>> = all_statuses.into_iter().map(|(addon_id, statuses)| {
        let items: Vec<serde_json::Value> = statuses.into_iter().map(|s| {
            let badge = s.badge.map(|b| serde_json::json!({
                "value": b.value, "color": b.color,
            }));
            let mut status_json = serde_json::json!({
                "id": s.id,
                "action": s.action,
                "view": s.view.into_iter().map(|e| serde_json::json!({
                    "type": e.element_type, "value": e.value, "color": e.color,
                })).collect::<Vec<_>>(),
                "options_json": s.options_json,
                "badge": badge,
            });
            if let Some(ui_action) = s.ui_action {
                status_json["ui_action"] = ui_action;
            }
            status_json
        }).collect();
        (addon_id, items)
    }).collect();

    Ok(Json(ApiResponse { data: serde_json::json!(result) }))
}

#[utoipa::path(post, path = "/api/addon/{addon_id}/commands/{command}", tag = "addons",
    request_body = ExecuteAddonCommandBody,
    responses((status = 200, body = ApiResponse<ExecuteAddonCommandResponse>))
)]
pub async fn execute_addon_command(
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

#[utoipa::path(put, path = "/api/addon/{addon_id}/status", tag = "addons",
    request_body = UpdateAddonStatusBody,
    responses((status = 200), (status = 404))
)]
pub async fn update_addon_status(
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
        &addon_id, &body.status_id, view, &body.options_json.unwrap_or_default(), None,
    ).await?;

    Ok(axum::http::StatusCode::OK)
}

#[utoipa::path(get, path = "/api/addon/{addon_id}/settings", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_addon_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let settings = ctx.db.get_addon_settings(&addon_id).await?;

    Ok(Json(ApiResponse { data: settings }))
}

#[utoipa::path(put, path = "/api/addon/{addon_id}/settings", tag = "addons",
    request_body = UpdateAddonSettingsBody,
    responses((status = 200), (status = 403), (status = 404))
)]
pub async fn update_addon_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
    auth: AuthUser,
    Json(body): Json<UpdateAddonSettingsBody>,
) -> Result<axum::http::StatusCode> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to change addon settings"));
    }

    ctx.db.set_addon_settings(&addon_id, &body.settings).await?;

    Ok(axum::http::StatusCode::OK)
}

#[utoipa::path(post, path = "/api/addon/install", tag = "addons",
    request_body = InstallAddonBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 400))
)]
pub async fn install_addon(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<InstallAddonBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to install addons"));
    }

    let entry = ctx.registry.install_addon(&body.source, &ctx.db).await?;

    ctx.broadcast_event("addon_list_changed", &serde_json::json!({
        "action": "installed",
        "addon_id": entry.id,
    }), None);

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "id": entry.id,
            "name": entry.name,
            "version": entry.version,
            "description": entry.description,
            "author": entry.author,
            "license": entry.license,
            "source": entry.source,
            "source_url": entry.source_url,
        }),
    }))
}

#[utoipa::path(get, path = "/api/addon/{addon_id}", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn get_addon(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if let Ok(entry) = ctx.db.get_installed_addon(&addon_id).await {
        if let Some(entry) = entry {
            return Ok(Json(ApiResponse {
                data: serde_json::json!({
                    "id": entry.id,
                    "name": entry.name,
                    "version": entry.version,
                    "description": entry.description,
                    "author": entry.author,
                    "license": entry.license,
                    "source": entry.source,
                    "source_url": entry.source_url,
                    "installed_at": entry.installed_at,
                    "updated_at": entry.updated_at,
                }),
            }));
        }
    }

    if let Ok(addon_info) = ctx.addon_manager.entry_for_id(&addon_id) {
        let manifest = &addon_info.manifest;
        return Ok(Json(ApiResponse {
            data: serde_json::json!({
                "id": manifest.id,
                "name": manifest.name,
                "version": manifest.version,
                "description": manifest.description,
                "author": manifest.author,
                "license": manifest.license,
                "source": "builtin",
                "source_url": "",
                "installed_at": "",
                "updated_at": "",
            }),
        }));
    }

    Err(super::helpers::not_found("Addon not found"))
}

#[utoipa::path(delete, path = "/api/addon/{addon_id}", tag = "addons",
    responses((status = 200), (status = 400), (status = 404))
)]
pub async fn uninstall_addon(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to uninstall addons"));
    }

    if crate::addon_manager::AddonManager::is_core_addon(&addon_id) {
        return Err(super::helpers::bad_request("Cannot uninstall core addon"));
    }

    ctx.registry.uninstall_addon(&addon_id, &ctx.db).await?;

    ctx.broadcast_event("addon_list_changed", &serde_json::json!({
        "action": "uninstalled",
        "addon_id": addon_id,
    }), None);

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "id": addon_id,
            "uninstalled": true,
        }),
    }))
}

#[utoipa::path(post, path = "/api/addon/{addon_id}/update", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 400), (status = 404))
)]
pub async fn update_addon(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to update addons"));
    }

    let entry = ctx.registry.update_addon(&addon_id, &ctx.db).await?;

    ctx.broadcast_event("addon_list_changed", &serde_json::json!({
        "action": "updated",
        "addon_id": entry.id,
    }), None);

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "id": entry.id,
            "name": entry.name,
            "version": entry.version,
            "description": entry.description,
            "author": entry.author,
            "license": entry.license,
            "source": entry.source,
            "source_url": entry.source_url,
        }),
    }))
}

// ─── Addon UI Settings ─────────────────────────────────────────────────

pub async fn get_global_ui_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<Vec<AddonUiSettingBody>>>> {
    let settings = ctx.db.get_global_addon_ui_settings().await?;
    let addon_metas = ctx.addon_manager.list_addon_meta().await;

    // Build set of current valid items from addon manifests
    let mut current_items: std::collections::HashSet<(String, String, String)> = std::collections::HashSet::new();
    for meta in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta.id).await {
            for status in &manifest.statuses {
                current_items.insert((meta.id.clone(), "status".to_string(), status.id.clone()));
            }
            for cmd in &manifest.commands {
                if cmd.pane.is_empty() {
                    current_items.insert((meta.id.clone(), "command".to_string(), cmd.name.clone()));
                }
            }
        }
    }

    // Sync settings with current items
    let mut synced_settings: Vec<crate::db::addon_ui::AddonUiSetting> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut needs_update = false;

    // Keep existing settings that are still valid
    for s in &settings {
        let key = (s.addon_id.clone(), s.item_type.clone(), s.item_id.clone());
        if current_items.contains(&key) && !seen.contains(&key) {
            seen.insert(key);
            synced_settings.push(s.clone());
        } else {
            needs_update = true;
        }
    }

    // Add new items that don't exist in settings yet (default to "disabled")
    let mut order = synced_settings.len() as i32;
    for meta in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta.id).await {
            for status in &manifest.statuses {
                let key = (meta.id.clone(), "status".to_string(), status.id.clone());
                if !seen.contains(&key) {
                    seen.insert(key);
                    synced_settings.push(crate::db::addon_ui::AddonUiSetting {
                        addon_id: meta.id.clone(),
                        item_type: "status".to_string(),
                        item_id: status.id.clone(),
                        location: "disabled".to_string(),
                        sort_order: order,
                    });
                    order += 1;
                    needs_update = true;
                }
            }
            for cmd in &manifest.commands {
                if cmd.pane.is_empty() {
                    let key = (meta.id.clone(), "command".to_string(), cmd.name.clone());
                    if !seen.contains(&key) {
                        seen.insert(key);
                        synced_settings.push(crate::db::addon_ui::AddonUiSetting {
                            addon_id: meta.id.clone(),
                            item_type: "command".to_string(),
                            item_id: cmd.name.clone(),
                            location: "disabled".to_string(),
                            sort_order: order,
                        });
                        order += 1;
                        needs_update = true;
                    }
                }
            }
        }
    }

    if needs_update {
        for (i, s) in synced_settings.iter_mut().enumerate() {
            s.sort_order = i as i32;
        }
        let _ = ctx.db.set_global_addon_ui_settings(&synced_settings).await;
    }

    let result: Vec<AddonUiSettingBody> = synced_settings.into_iter().map(|s| AddonUiSettingBody {
        addon_id: s.addon_id,
        item_type: s.item_type,
        item_id: s.item_id,
        location: s.location,
        sort_order: s.sort_order,
    }).collect();

    Ok(Json(ApiResponse { data: result }))
}

pub async fn update_global_ui_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<UpdateAddonUiSettingsBody>,
) -> Result<axum::http::StatusCode> {
    let settings: Vec<crate::db::addon_ui::AddonUiSetting> = body.settings.into_iter().map(|s| {
        crate::db::addon_ui::AddonUiSetting {
            addon_id: s.addon_id,
            item_type: s.item_type,
            item_id: s.item_id,
            location: s.location,
            sort_order: s.sort_order,
        }
    }).collect();

    ctx.db.set_global_addon_ui_settings(&settings).await?;

    ctx.broadcast_event("addon_ui_settings_changed", &serde_json::json!({}), None);

    Ok(axum::http::StatusCode::OK)
}

pub async fn get_effective_ui_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<Vec<EffectiveAddonUiItemResponse>>>> {
    let items = ctx.db.get_effective_addon_ui_settings(Some(workspace_id)).await?;
    let result: Vec<EffectiveAddonUiItemResponse> = items.into_iter().map(|i| {
        EffectiveAddonUiItemResponse {
            addon_id: i.addon_id,
            item_id: i.item_id,
            item_type: i.item_type,
            location: i.location,
            sort_order: i.sort_order,
            is_global: i.is_global,
        }
    }).collect();

    Ok(Json(ApiResponse { data: result }))
}

pub async fn update_workspace_overrides(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
    Json(body): Json<UpdateAddonWorkspaceOverridesBody>,
) -> Result<axum::http::StatusCode> {
    let overrides: Vec<crate::db::addon_ui::AddonWorkspaceOverride> = body.overrides.into_iter().map(|o| {
        crate::db::addon_ui::AddonWorkspaceOverride {
            workspace_id,
            addon_id: o.addon_id,
            item_type: o.item_type,
            item_id: o.item_id,
            location: o.location,
            sort_order: o.sort_order,
        }
    }).collect();

    ctx.db.set_workspace_addon_overrides(workspace_id, &overrides).await?;

    ctx.broadcast_event("addon_ui_settings_changed", &serde_json::json!({
        "workspace_id": workspace_id,
    }), Some(workspace_id));

    Ok(axum::http::StatusCode::OK)
}

// ─── Addon Collection Settings ────────────────────────────────────────────

pub async fn get_global_collection_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<Vec<AddonCollectionSettingBody>>>> {
    let settings = ctx.db.get_global_addon_collection_settings().await?;
    let addon_metas = ctx.addon_manager.list_addon_meta().await;

    let mut current_collections: std::collections::HashSet<(String, String)> = std::collections::HashSet::new();
    for meta in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta.id).await {
            for (id, _name) in &manifest.collections {
                current_collections.insert((meta.id.clone(), id.clone()));
            }
        }
    }

    let mut synced_settings: Vec<crate::db::addon_collection::AddonCollectionSetting> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut needs_update = false;

    for s in &settings {
        let key = (s.addon_id.clone(), s.collection_id.clone());
        if current_collections.contains(&key) && !seen.contains(&key) {
            seen.insert(key);
            synced_settings.push(s.clone());
        } else {
            needs_update = true;
        }
    }

    for meta in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta.id).await {
            for (id, _name) in &manifest.collections {
                let key = (meta.id.clone(), id.clone());
                if !seen.contains(&key) {
                    seen.insert(key);
                    synced_settings.push(crate::db::addon_collection::AddonCollectionSetting {
                        addon_id: meta.id.clone(),
                        collection_id: id.clone(),
                        enabled: true,
                    });
                    needs_update = true;
                }
            }
        }
    }

    if needs_update {
        let _ = ctx.db.set_global_addon_collection_settings(&synced_settings).await;
    }

    let result: Vec<AddonCollectionSettingBody> = synced_settings.into_iter().map(|s| AddonCollectionSettingBody {
        addon_id: s.addon_id,
        collection_id: s.collection_id,
        enabled: s.enabled,
    }).collect();

    Ok(Json(ApiResponse { data: result }))
}

pub async fn update_global_collection_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<UpdateAddonCollectionSettingsBody>,
) -> Result<axum::http::StatusCode> {
    let settings: Vec<crate::db::addon_collection::AddonCollectionSetting> = body.settings.into_iter().map(|s| {
        crate::db::addon_collection::AddonCollectionSetting {
            addon_id: s.addon_id,
            collection_id: s.collection_id,
            enabled: s.enabled,
        }
    }).collect();

    ctx.db.set_global_addon_collection_settings(&settings).await?;
    ctx.broadcast_event("addon_collection_settings_changed", &serde_json::json!({}), None);

    Ok(axum::http::StatusCode::OK)
}

pub async fn get_effective_collection_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<Vec<EffectiveAddonCollectionResponse>>>> {
    let items = ctx.db.get_effective_addon_collection_settings(Some(workspace_id)).await?;
    let result: Vec<EffectiveAddonCollectionResponse> = items.into_iter().map(|i| {
        EffectiveAddonCollectionResponse {
            addon_id: i.addon_id,
            collection_id: i.collection_id,
            enabled: i.enabled,
            is_global: i.is_global,
        }
    }).collect();

    Ok(Json(ApiResponse { data: result }))
}

pub async fn update_workspace_collection_overrides(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
    Json(body): Json<UpdateAddonCollectionOverridesBody>,
) -> Result<axum::http::StatusCode> {
    let overrides: Vec<crate::db::addon_collection::AddonCollectionOverride> = body.overrides.into_iter().map(|o| {
        crate::db::addon_collection::AddonCollectionOverride {
            workspace_id,
            addon_id: o.addon_id,
            collection_id: o.collection_id,
            enabled: o.enabled,
        }
    }).collect();

    ctx.db.set_workspace_addon_collection_overrides(workspace_id, &overrides).await?;
    ctx.broadcast_event("addon_collection_settings_changed", &serde_json::json!({
        "workspace_id": workspace_id,
    }), Some(workspace_id));

    Ok(axum::http::StatusCode::OK)
}
