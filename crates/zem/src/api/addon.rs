use std::sync::Arc;
use axum::extract::{Extension, Path, Query};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::Deserialize;

use super::api_types::*;
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{get_workspace_id_for_pane, Result, forbidden};
use super::middleware::AuthUser;
use crate::types::UserRole;

#[derive(Deserialize)]
pub struct WorkspaceQuery {
    pub workspace_id: Option<i32>,
}

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_addons))
        .route("/install", post(install_addon))
        .route("/actions", get(get_all_actions))
        .route(
            "/actions/positions",
            get(get_global_positions).put(update_global_positions),
        )
        .route("/actions/positions/{workspace_id}", get(get_effective_positions))
        .route(
            "/actions/positions/{workspace_id}/overrides",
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
        .route("/{addon_id}/queries/{query}", post(execute_addon_query))
        .route("/{addon_id}/mutations/{mutation}", post(execute_addon_mutation))
        .route("/{addon_id}/actions/{action_id}", put(update_action))
        .route("/{addon_id}/actions", get(get_addon_actions))
        .route("/{addon_id}/actions/{action_id}", get(get_addon_action))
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
    Query(query): Query<WorkspaceQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let ws = query.workspace_id.unwrap_or(0);
    let manifest = ctx.addon_manager.get_addon_manifest(&addon_id, ws).await
        .ok_or_else(|| super::helpers::not_found("Addon not found"))?;

    let result = serde_json::json!({
        "id": manifest.id,
        "name": manifest.name,
        "version": manifest.version,
        "description": manifest.description,
        "author": manifest.author,
        "commands": manifest.commands.into_iter().map(|c| serde_json::json!({
            "name": c.name,
            "kind": c.kind.as_str(),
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
        "actions": manifest.actions.into_iter().map(|a| {
            let badge = a.badge.map(|b| serde_json::json!({
                "value": b.value, "color": b.color,
            }));
            let mut action_json = serde_json::json!({
                "id": a.id,
                "action": a.action,
                "kind": a.kind.as_str(),
                "view": a.view.into_iter().map(|e| serde_json::json!({
                    "type": e.element_type, "value": e.value, "color": e.color,
                })).collect::<Vec<_>>(),
                "options_json": a.options_json,
                "badge": badge,
            });
            if let Some(ui_action) = a.ui_action {
                action_json["ui_action"] = ui_action;
            }
            action_json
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

pub async fn get_addon_actions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
    Query(query): Query<WorkspaceQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let ws = query.workspace_id.unwrap_or(0);
    let actions = ctx.addon_manager.get_addon_actions(&addon_id, ws).await;
    let result: Vec<serde_json::Value> = actions.into_iter().map(|a| {
        let badge = a.badge.map(|b| serde_json::json!({
            "value": b.value, "color": b.color,
        }));
        let mut action_json = serde_json::json!({
            "id": a.id,
            "action": a.action,
            "kind": a.kind.as_str(),
            "view": a.view.into_iter().map(|e| serde_json::json!({
                "type": e.element_type, "value": e.value, "color": e.color,
            })).collect::<Vec<_>>(),
            "options_json": a.options_json,
            "badge": badge,
        });
        if let Some(ui_action) = a.ui_action {
            action_json["ui_action"] = ui_action;
        }
        action_json
    }).collect();

    Ok(Json(ApiResponse { data: serde_json::json!(result) }))
}

pub async fn get_addon_action(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, action_id)): Path<(String, String)>,
    Query(query): Query<WorkspaceQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let ws = query.workspace_id.unwrap_or(0);
    let action = ctx.addon_manager.get_addon_action(&addon_id, &action_id, ws).await
        .ok_or_else(|| super::helpers::not_found("Action not found"))?;

    let badge = action.badge.map(|b| serde_json::json!({
        "value": b.value, "color": b.color,
    }));
    let mut action_json = serde_json::json!({
        "id": action.id,
        "action": action.action,
        "kind": action.kind.as_str(),
        "view": action.view.into_iter().map(|e| serde_json::json!({
            "type": e.element_type, "value": e.value, "color": e.color,
        })).collect::<Vec<_>>(),
        "options_json": action.options_json,
        "badge": badge,
    });
    if let Some(ui_action) = action.ui_action {
        action_json["ui_action"] = ui_action;
    }

    Ok(Json(ApiResponse { data: action_json }))
}

pub async fn get_all_actions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(query): Query<WorkspaceQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let ws = query.workspace_id.unwrap_or(0);
    let all_actions = ctx.addon_manager.get_all_actions(ws).await;
    let result: std::collections::BTreeMap<String, Vec<serde_json::Value>> = all_actions.into_iter().map(|(addon_id, actions)| {
        let items: Vec<serde_json::Value> = actions.into_iter().map(|a| {
            let badge = a.badge.map(|b| serde_json::json!({
                "value": b.value, "color": b.color,
            }));
            let mut action_json = serde_json::json!({
                "id": a.id,
                "action": a.action,
                "kind": a.kind.as_str(),
                "view": a.view.into_iter().map(|e| serde_json::json!({
                    "type": e.element_type, "value": e.value, "color": e.color,
                })).collect::<Vec<_>>(),
                "options_json": a.options_json,
                "badge": badge,
            });
            if let Some(ui_action) = a.ui_action {
                action_json["ui_action"] = ui_action;
            }
            action_json
        }).collect();
        (addon_id, items)
    }).collect();

    Ok(Json(ApiResponse { data: serde_json::json!(result) }))
}

#[utoipa::path(post, path = "/api/addon/{addon_id}/queries/{query}", tag = "addons",
    request_body = ExecuteAddonOperationBody,
    responses((status = 200, body = ApiResponse<ExecuteAddonOperationResponse>))
)]
pub async fn execute_addon_query(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, query)): Path<(String, String)>,
    auth: AuthUser,
    Json(body): Json<ExecuteAddonOperationBody>,
) -> Result<Json<ApiResponse<ExecuteAddonOperationResponse>>> {
    execute_addon_operation(
        &ctx,
        &auth,
        Permission::Read,
        crate::addon_manager::CommandKind::Query,
        &addon_id,
        &query,
        body,
    )
    .await
}

#[utoipa::path(post, path = "/api/addon/{addon_id}/mutations/{mutation}", tag = "addons",
    request_body = ExecuteAddonOperationBody,
    responses((status = 200, body = ApiResponse<ExecuteAddonOperationResponse>))
)]
pub async fn execute_addon_mutation(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, mutation)): Path<(String, String)>,
    auth: AuthUser,
    Json(body): Json<ExecuteAddonOperationBody>,
) -> Result<Json<ApiResponse<ExecuteAddonOperationResponse>>> {
    execute_addon_operation(
        &ctx,
        &auth,
        Permission::Write,
        crate::addon_manager::CommandKind::Mutation,
        &addon_id,
        &mutation,
        body,
    )
    .await
}

/// Resolve workspace access for the operation, then dispatch it to the addon.
/// The permission is inherent in the endpoint: queries are read-only (Read),
/// mutations require write access. No manifest lookup is needed — the kind is
/// self-explanatory.
async fn execute_addon_operation(
    ctx: &AppContext,
    auth: &AuthUser,
    required: Permission,
    kind: crate::addon_manager::CommandKind,
    addon_id: &str,
    operation: &str,
    body: ExecuteAddonOperationBody,
) -> Result<Json<ApiResponse<ExecuteAddonOperationResponse>>> {
    let pane_id = body.pane_id.unwrap_or(0);
    if let Some(ws_id) = body.workspace_id {
        check_workspace_access(ctx, ws_id, auth, &required).await?;
    } else if pane_id > 0 {
        if let Some(ws_id) = get_workspace_id_for_pane(&ctx.db, pane_id).await {
            check_workspace_access(ctx, ws_id, auth, &required).await?;
        }
    }

    // Resolve the working directory for the target pane (pane → tab → project
    // cwd, falling back to the workspace base directory) and forward it to the
    // addon so commands can run in the project's working directory without the
    // client passing a cwd.
    let resolved_cwd = if pane_id > 0 {
        super::helpers::resolve_pane_cwd(&ctx.db, pane_id).await
    } else {
        None
    };

    let result = match kind {
        crate::addon_manager::CommandKind::Query => {
            ctx.addon_manager
                .execute_addon_query(
                    addon_id,
                    operation,
                    body.params.unwrap_or_default().as_bytes(),
                    body.pane.as_deref(),
                    if pane_id == 0 { None } else { Some(pane_id) },
                    resolved_cwd.as_deref(),
                )
                .await?
        }
        crate::addon_manager::CommandKind::Mutation => {
            ctx.addon_manager
                .execute_addon_mutation(
                    addon_id,
                    operation,
                    body.params.unwrap_or_default().as_bytes(),
                    body.pane.as_deref(),
                    if pane_id == 0 { None } else { Some(pane_id) },
                    resolved_cwd.as_deref(),
                )
                .await?
        }
    };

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
        data: ExecuteAddonOperationResponse {
            is_final,
            result: payload,
            error: error.to_string(),
        },
    }))
}

#[utoipa::path(put, path = "/api/addon/{addon_id}/actions/{action_id}", tag = "addons",
    request_body = UpdateActionBody,
    responses((status = 200), (status = 404))
)]
pub async fn update_action(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, action_id)): Path<(String, String)>,
    Query(query): Query<WorkspaceQuery>,
    Json(body): Json<UpdateActionBody>,
) -> Result<axum::http::StatusCode> {
    let ws = query.workspace_id.unwrap_or(0);
    let view: Vec<crate::addon_manager::StatusElement> = body.view.into_iter().map(|e| {
        crate::addon_manager::StatusElement {
            element_type: e.element_type,
            value: e.value,
            color: e.color,
        }
    }).collect();

    ctx.addon_manager.update_action(
        &addon_id, &action_id, ws, view, &body.options_json.unwrap_or_default(), None,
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

// ─── Action Positions ──────────────────────────────────────────────

pub async fn get_global_positions(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<Vec<ActionGroup>>>> {
    let positions = ctx.db.get_global_positions().await?;
    let addon_metas = ctx.addon_manager.list_addon_meta().await;

    let mut addon_meta_map: std::collections::HashMap<String, AddonMetaBody> = std::collections::HashMap::new();
    for m in &addon_metas {
        addon_meta_map.insert(m.id.clone(), AddonMetaBody {
            id: m.id.clone(),
            name: m.name.clone(),
            version: m.version.clone(),
            description: m.description.clone(),
            author: m.author.clone(),
        });
    }

    // Build manifest metadata lookup: (addon_id, action_id) -> (title, icon, description)
    let mut meta: std::collections::HashMap<(String, String), (String, String, String)> = std::collections::HashMap::new();
    for meta_entry in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta_entry.id, 0).await {
            for action in &manifest.actions {
                meta.insert((meta_entry.id.clone(), action.id.clone()), (action.title.clone(), action.icon.clone(), action.description.clone()));
            }
        }
    }

    let mut current_items: std::collections::HashSet<(String, String, String)> = std::collections::HashSet::new();
    for (addon_id, action_id) in meta.keys() {
        current_items.insert((addon_id.clone(), "action".to_string(), action_id.clone()));
    }

    let mut synced: Vec<crate::db::action_positions::ActionPosition> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut needs_update = false;

    for p in &positions {
        let key = (p.addon_id.clone(), p.item_type.clone(), p.item_id.clone());
        if current_items.contains(&key) && !seen.contains(&key) {
            seen.insert(key);
            synced.push(p.clone());
        } else {
            needs_update = true;
        }
    }

    let mut order = synced.len() as i32;
    for (addon_id, action_id) in meta.keys() {
        let key = (addon_id.clone(), "action".to_string(), action_id.clone());
        if !seen.contains(&key) {
            seen.insert(key);
            synced.push(crate::db::action_positions::ActionPosition {
                addon_id: addon_id.clone(),
                item_type: "action".to_string(),
                item_id: action_id.clone(),
                location: "disabled".to_string(),
                sort_order: order,
            });
            order += 1;
            needs_update = true;
        }
    }

    if needs_update {
        for (i, p) in synced.iter_mut().enumerate() {
            p.sort_order = i as i32;
        }
        let _ = ctx.db.set_global_positions(&synced).await;
    }

    let mut groups: std::collections::BTreeMap<String, ActionGroup> = std::collections::BTreeMap::new();
    for p in &synced {
        let addon_meta = addon_meta_map.get(&p.addon_id).cloned().unwrap_or_else(|| AddonMetaBody {
            id: p.addon_id.clone(),
            name: p.addon_id.clone(),
            version: String::new(),
            description: String::new(),
            author: String::new(),
        });
        let group = groups.entry(p.addon_id.clone()).or_insert(ActionGroup {
            addon: addon_meta,
            actions: Vec::new(),
        });
        let m = meta.get(&(p.addon_id.clone(), p.item_id.clone()));
        group.actions.push(ActionPositionBody {
            addon_id: p.addon_id.clone(),
            item_type: p.item_type.clone(),
            item_id: p.item_id.clone(),
            title: m.map(|t| t.0.clone()).unwrap_or_default(),
            icon: m.map(|t| t.1.clone()).unwrap_or_default(),
            description: m.map(|t| t.2.clone()).unwrap_or_default(),
            location: p.location.clone(),
            sort_order: p.sort_order,
        });
    }

    let result: Vec<ActionGroup> = groups.into_values().collect();

    Ok(Json(ApiResponse { data: result }))
}

pub async fn update_global_positions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<UpdateActionPositionsBody>,
) -> Result<axum::http::StatusCode> {
    let mut incoming: std::collections::HashMap<(String, String, String), crate::db::action_positions::ActionPosition> = std::collections::HashMap::new();
    for s in &body.positions {
        incoming.insert((s.addon_id.clone(), s.item_type.clone(), s.item_id.clone()), crate::db::action_positions::ActionPosition {
            addon_id: s.addon_id.clone(),
            item_type: s.item_type.clone(),
            item_id: s.item_id.clone(),
            location: s.location.clone(),
            sort_order: s.sort_order,
        });
    }

    let existing = ctx.db.get_global_positions().await?;
    let mut merged: Vec<crate::db::action_positions::ActionPosition> = existing.into_iter()
        .filter(|p| p.location == "disabled" && !incoming.contains_key(&(p.addon_id.clone(), p.item_type.clone(), p.item_id.clone())))
        .collect();
    merged.extend(incoming.into_values());

    ctx.db.set_global_positions(&merged).await?;

    ctx.broadcast_event("action_positions_changed", &serde_json::json!({}), None);

    Ok(axum::http::StatusCode::OK)
}

pub async fn get_effective_positions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
) -> Result<Json<ApiResponse<Vec<EffectiveActionGroup>>>> {
    let items = ctx.db.get_effective_positions(Some(workspace_id)).await?;
    let addon_metas = ctx.addon_manager.list_addon_meta().await;

    let mut addon_meta_map: std::collections::HashMap<String, AddonMetaBody> = std::collections::HashMap::new();
    for m in &addon_metas {
        addon_meta_map.insert(m.id.clone(), AddonMetaBody {
            id: m.id.clone(),
            name: m.name.clone(),
            version: m.version.clone(),
            description: m.description.clone(),
            author: m.author.clone(),
        });
    }

    // Build metadata lookup from manifests
    let mut meta: std::collections::HashMap<(String, String), (String, String, String)> = std::collections::HashMap::new();
    for meta_entry in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta_entry.id, 0).await {
            for action in &manifest.actions {
                meta.insert((meta_entry.id.clone(), action.id.clone()), (action.title.clone(), action.icon.clone(), action.description.clone()));
            }
        }
    }

    let mut groups: std::collections::BTreeMap<String, EffectiveActionGroup> = std::collections::BTreeMap::new();
    for i in &items {
        let addon_meta = addon_meta_map.get(&i.addon_id).cloned().unwrap_or_else(|| AddonMetaBody {
            id: i.addon_id.clone(),
            name: i.addon_id.clone(),
            version: String::new(),
            description: String::new(),
            author: String::new(),
        });
        let group = groups.entry(i.addon_id.clone()).or_insert(EffectiveActionGroup {
            addon: addon_meta,
            actions: Vec::new(),
        });
        let m = meta.get(&(i.addon_id.clone(), i.item_id.clone()));
        group.actions.push(EffectiveActionPositionResponse {
            addon_id: i.addon_id.clone(),
            item_id: i.item_id.clone(),
            item_type: i.item_type.clone(),
            title: m.map(|t| t.0.clone()).unwrap_or_default(),
            icon: m.map(|t| t.1.clone()).unwrap_or_default(),
            description: m.map(|t| t.2.clone()).unwrap_or_default(),
            location: i.location.clone(),
            sort_order: i.sort_order,
            is_global: i.is_global,
        });
    }

    let result: Vec<EffectiveActionGroup> = groups.into_values().collect();

    Ok(Json(ApiResponse { data: result }))
}

pub async fn update_workspace_overrides(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(workspace_id): Path<i32>,
    Json(body): Json<UpdateActionWorkspaceOverridesBody>,
) -> Result<axum::http::StatusCode> {
    let overrides: Vec<crate::db::action_positions::ActionWorkspaceOverride> = body.overrides.into_iter().map(|o| {
        crate::db::action_positions::ActionWorkspaceOverride {
            workspace_id,
            addon_id: o.addon_id,
            item_type: o.item_type,
            item_id: o.item_id,
            location: o.location,
            sort_order: o.sort_order,
        }
    }).collect();

    ctx.db.set_workspace_overrides(workspace_id, &overrides).await?;

    ctx.broadcast_event("action_positions_changed", &serde_json::json!({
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
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta.id, 0).await {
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
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta.id, 0).await {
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
