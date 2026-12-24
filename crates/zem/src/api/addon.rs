use axum::extract::{Extension, Path, Query};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::*;
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{forbidden, Result};
use super::middleware::AuthUser;
use crate::db::addon::AddonRegistryEntry;
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_addons))
        .route("/install", post(install_addon))
        .route("/reload", post(reload_addons))
        .route("/actions", get(get_all_actions))
        .route(
            "/actions/positions",
            get(get_global_positions).put(update_global_positions),
        )
        .route("/actions/positions/effective", get(get_effective_positions))
        .route("/{addon_id}", get(get_addon).delete(uninstall_addon))
        .route("/{addon_id}/manifest", get(get_addon_manifest))
        .route("/{addon_id}/update", post(update_addon))
        .route("/{addon_id}/queries/{query}", post(execute_addon_query))
        .route(
            "/{addon_id}/mutations/{mutation}",
            post(execute_addon_mutation),
        )
        .route(
            "/{addon_id}/actions/{action_id}/execute",
            post(execute_addon_action),
        )
        .route("/{addon_id}/actions", get(get_addon_actions))
        .route(
            "/{addon_id}/actions/{action_id}",
            get(get_addon_action).put(update_action),
        )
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

    // Registry rows carry where an addon came from. `is_core` marks the addon
    // the server treats as built-in: the client hides update/uninstall for it.
    let registry: std::collections::HashMap<String, AddonRegistryEntry> = ctx
        .db
        .get_installed_addons()
        .await?
        .into_iter()
        .map(|entry| (entry.id.clone(), entry))
        .collect();

    let mut result: Vec<serde_json::Value> = Vec::with_capacity(addons.len());
    for mut addon in addons {
        // Variant configuration lives in the addon's settings on the server
        // (`pane_variants`): the catalog exposes the effective list — disabled
        // addon-managed variants removed, custom variants appended.
        let settings = ctx
            .db
            .get_addon_settings(&addon.id)
            .await
            .unwrap_or_default();
        crate::addon_manager::apply_variant_config(&mut addon.panes, &settings);
        let registry_entry = registry.get(&addon.id);
        let is_core = crate::addon_manager::AddonManager::is_core_addon(&addon.id);
        let source = registry_entry.map(|entry| entry.source.clone());
        let source_url = registry_entry.map(|entry| entry.source_url.clone());
        result.push(serde_json::json!({
            "id": addon.id,
            "name": addon.name,
            "version": addon.version,
            "description": addon.description,
            "author": addon.author,
            "repository": addon.repository,
            "panes": addon.panes,
            "is_core": is_core,
            "source": source,
            "source_url": source_url,
        }));
    }

    Ok(Json(ApiResponse {
        data: serde_json::json!(result),
    }))
}

#[derive(Deserialize, IntoParams)]
pub struct ReloadAddonsQuery {
    /// Restart every loaded addon, even the ones whose files and process are
    /// unchanged.
    force: Option<bool>,
}

/// Reconcile the running addons with the addons directory: restart every
/// addon from disk so rebuilt binaries and edited manifests take effect, load
/// directories added by hand, and unload addons whose directory is gone. No
/// server restart is involved.
#[utoipa::path(post, path = "/api/addon/reload", tag = "addons",
    params(("force" = Option<bool>, Query, description = "Restart addons even when unchanged")),
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403), (status = 500))
)]
pub async fn reload_addons(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Query(params): Query<ReloadAddonsQuery>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to reload addons"));
    }

    let force = params.force.unwrap_or(false);
    let report = ctx.addon_manager.reload_all(force).await?;

    // Clients rebuild the pane catalog on this event; some of the panes may
    // have been added or removed by the reload.
    let reload_event = serde_json::json!({
        "action": "reloaded",
        "reloaded": &report.reloaded,
        "added": &report.added,
        "removed": &report.removed,
    });
    ctx.broadcast_event("addon_list_changed", &reload_event);
    // The pane catalog re-registers cached modules, so it cannot pick up a new
    // extension bundle. Announce the reload separately: the web app reloads
    // itself to fetch the bundle that now matches the restarted addon.
    ctx.broadcast_event("addon_reloaded", &reload_event);
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));

    tracing::info!(
        reloaded = report.reloaded.len(),
        added = report.added.len(),
        unchanged = report.unchanged.len(),
        removed = report.removed.len(),
        failed = report.failed.len(),
        user = %auth.username,
        "addons reloaded"
    );

    Ok(Json(ApiResponse {
        data: serde_json::to_value(report)?,
    }))
}

#[utoipa::path(get, path = "/api/addon/{addon_id}/manifest", tag = "addons",
    params(("addon_id" = String, Path, description = "Addon id")),
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn get_addon_manifest(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let manifest = ctx
        .addon_manager
        .get_addon_manifest(&addon_id)
        .await
        .ok_or_else(|| super::helpers::not_found("Addon not found"))?;

    let result = serde_json::json!({
        "id": manifest.id,
        "name": manifest.name,
        "version": manifest.version,
        "description": manifest.description,
        "author": manifest.author,
        "operations": manifest.operations.into_iter().map(|operation| serde_json::json!({
            "name": operation.name,
            "kind": operation.kind.as_str(),
            "description": operation.description,
            "pane": operation.pane,
            "title": operation.title,
            "icon": operation.icon,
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
                "location": a.location,
                "requires_write": a.requires_write,
                "view": a.view.into_iter().map(|e| serde_json::json!({
                    "type": e.element_type, "value": e.value, "color": e.color, "data": e.data,
                })).collect::<Vec<_>>(),
                "options_json": a.options_json,
                "badge": badge,
                "executable": a.executable,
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
                "pane": f.pane,
                "section": f.section,
                "group": f.group,
                "choices": f.choices.into_iter().map(|ch| serde_json::json!({
                    "value": ch.value, "label": ch.label,
                })).collect::<Vec<_>>(),
            })
        }).collect::<Vec<_>>(),
    });

    Ok(Json(ApiResponse { data: result }))
}

#[utoipa::path(get, path = "/api/addon/{addon_id}/actions", tag = "addons",
    params(("addon_id" = String, Path, description = "Addon id")),
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_addon_actions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let actions = ctx.addon_manager.get_addon_actions(&addon_id).await;
    let result: Vec<serde_json::Value> = actions
        .into_iter()
        .map(|a| {
            let badge = a.badge.map(|b| {
                serde_json::json!({
                    "value": b.value, "color": b.color,
                })
            });
            let mut action_json = serde_json::json!({
            "id": a.id,
            "requires_write": a.requires_write,
            "view": a.view.into_iter().map(|e| serde_json::json!({
                "type": e.element_type, "value": e.value, "color": e.color, "data": e.data,
            })).collect::<Vec<_>>(),                "options_json": a.options_json,
                "badge": badge,
                "executable": a.executable,
            });
            if let Some(ui_action) = a.ui_action {
                action_json["ui_action"] = ui_action;
            }
            action_json
        })
        .collect();

    Ok(Json(ApiResponse {
        data: serde_json::json!(result),
    }))
}

#[utoipa::path(get, path = "/api/addon/{addon_id}/actions/{action_id}", tag = "addons",
    params(
        ("addon_id" = String, Path, description = "Addon id"),
        ("action_id" = String, Path, description = "Action id"),
    ),
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn get_addon_action(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, action_id)): Path<(String, String)>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let action = ctx
        .addon_manager
        .get_addon_action(&addon_id, &action_id)
        .await
        .ok_or_else(|| super::helpers::not_found("Action not found"))?;

    let badge = action.badge.map(|b| {
        serde_json::json!({
            "value": b.value, "color": b.color,
        })
    });
    let mut action_json = serde_json::json!({
        "id": action.id,
        "requires_write": action.requires_write,
        "view": action.view.into_iter().map(|e| serde_json::json!({
            "type": e.element_type, "value": e.value, "color": e.color, "data": e.data,
        })).collect::<Vec<_>>(),
        "options_json": action.options_json,
        "badge": badge,
        "executable": action.executable,
    });
    if let Some(ui_action) = action.ui_action {
        action_json["ui_action"] = ui_action;
    }

    Ok(Json(ApiResponse { data: action_json }))
}

#[utoipa::path(post, path = "/api/addon/{addon_id}/actions/{action_id}/execute", tag = "addons",
    params(
        ("addon_id" = String, Path, description = "Addon id"),
        ("action_id" = String, Path, description = "Action id"),
    ),
    request_body = ExecuteAddonActionBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403), (status = 404))
)]
pub async fn execute_addon_action(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, action_id)): Path<(String, String)>,
    auth: AuthUser,
    Json(body): Json<ExecuteAddonActionBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let pane_id = body.pane_id.unwrap_or(0);

    let action = ctx
        .addon_manager
        .get_addon_action(&addon_id, &action_id)
        .await
        .ok_or_else(|| super::helpers::not_found("Action not found"))?;

    let required = if action.requires_write {
        Permission::Write
    } else {
        Permission::Read
    };
    check_access(&auth, &required)?;

    let cwd = if pane_id > 0 {
        super::helpers::resolve_pane_cwd(&ctx.db, pane_id).await
    } else {
        // Status-bar actions are session-scoped, not pane-scoped: a click with no
        // pane_id must resolve the same directory the status bar is already
        // showing, which is the focused session's (see `activate_session_cwd`).
        // Without this, `cwd` is empty and addons reject the click with
        // "no working directory for this project".
        match ctx.get_focused_session_id().await {
            Some(session_id) => super::helpers::resolve_session_cwd(&ctx.db, session_id).await,
            None => None,
        }
    };
    let result = ctx
        .addon_manager
        .execute_addon_action(
            &addon_id,
            &action_id,
            body.params.unwrap_or_default().as_bytes(),
            if pane_id == 0 { None } else { Some(pane_id) },
            cwd.as_deref(),
        )
        .await;

    match result {
        Ok(mut data) => {
            let open_name = data
                .get("open_pane")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            if let Some(open_name) = open_name {
                // Addons address their panes by bare name; everything else
                // (stored panes, the client) uses the qualified pane id.
                let open_id = crate::types::pane_id(&addon_id, &open_name);
                if let Some(obj) = data.as_object_mut() {
                    obj.insert("open_pane".into(), serde_json::json!(open_id));
                }
                let open_kind = open_id.as_str();
                let behavior = data
                    .get("pane_behavior")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let params = data.get("params");

                match behavior {
                    // focus_existing: always focus the first pane of this kind,
                    // falling back to creating a new one.
                    "focus_existing" => {
                        if let Some(existing) =
                            find_any_pane_of_kind(&ctx.db, pane_id, open_kind).await
                        {
                            let mut resp = serde_json::json!({
                                "focus_pane_id": existing,
                            });
                            if let Some(p) = params {
                                resp["params"] = p.clone();
                            }
                            data = resp;
                        }
                        // else: no pane of this kind → fall through to open_pane
                    }
                    // force_create: never reuse. Strip pane_behavior so the
                    // client just creates a new pane.
                    "force_create" => {
                        if let Some(obj) = data.as_object_mut() {
                            obj.remove("pane_behavior");
                        }
                    }
                    // Default: match existing pane by params (e.g. noteId).
                    _ => {
                        if let Some(p) = params {
                            if let Some(existing) =
                                find_existing_pane_for_params(&ctx.db, pane_id, open_kind, p).await
                            {
                                data = serde_json::json!({
                                    "focus_pane_id": existing,
                                    "params": p,
                                });
                            }
                        }
                    }
                }
            }
            Ok(Json(ApiResponse { data }))
        }
        Err(error) => Ok(Json(ApiResponse {
            data: serde_json::json!({ "error": error }),
        })),
    }
}

#[utoipa::path(get, path = "/api/addon/actions", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_all_actions(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let all_actions = ctx.addon_manager.get_all_actions().await;
    let result: std::collections::BTreeMap<String, Vec<serde_json::Value>> = all_actions
        .into_iter()
        .map(|(addon_id, actions)| {
            let items: Vec<serde_json::Value> = actions
                .into_iter()
                .map(|a| {
                    let badge = a.badge.map(|b| {
                        serde_json::json!({
                            "value": b.value, "color": b.color,
                        })
                    });
                    let mut action_json = serde_json::json!({
                        "id": a.id,
                        "requires_write": a.requires_write,
                        "view": a.view.into_iter().map(|e| serde_json::json!({
                            "type": e.element_type, "value": e.value, "color": e.color, "data": e.data,
                        })).collect::<Vec<_>>(),
                        "options_json": a.options_json,
                        "badge": badge,
                        "executable": a.executable,
                    });
                    if let Some(ui_action) = a.ui_action {
                        action_json["ui_action"] = ui_action;
                    }
                    action_json
                })
                .collect();
            (addon_id, items)
        })
        .collect();

    Ok(Json(ApiResponse {
        data: serde_json::json!(result),
    }))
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
        &Permission::Read,
        crate::addon_manager::OperationKind::Query,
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
        &Permission::Write,
        crate::addon_manager::OperationKind::Mutation,
        &addon_id,
        &mutation,
        body,
    )
    .await
}

/// Enforce the endpoint's permission, then dispatch the operation to the
/// addon. Queries are read-only (Read); mutations require write access.
async fn execute_addon_operation(
    ctx: &AppContext,
    auth: &AuthUser,
    required: &Permission,
    kind: crate::addon_manager::OperationKind,
    addon_id: &str,
    operation: &str,
    body: ExecuteAddonOperationBody,
) -> Result<Json<ApiResponse<ExecuteAddonOperationResponse>>> {
    let pane_id = body.pane_id.unwrap_or(0);
    check_access(auth, required)?;

    // Resolve the working directory for the target pane (pane → tab →
    // session cwd) and forward it to the addon so commands can run in the
    // session's working directory without the client passing a cwd.
    let resolved_cwd = if pane_id > 0 {
        super::helpers::resolve_pane_cwd(&ctx.db, pane_id).await
    } else {
        None
    };

    // Merge the pane's resolved session id into the payload so addons can
    // scope data per session (e.g. notes visible only in their session)
    // without the client having to know or send it. The server is the
    // authority on which session a pane belongs to.
    let session_id = if pane_id > 0 {
        super::helpers::get_session_id_for_pane(&ctx.db, pane_id)
            .await
            .unwrap_or(0)
    } else {
        0
    };
    let params = inject_session_id(body.params.as_deref(), session_id)
        .unwrap_or_else(|| body.params.unwrap_or_default());

    let result = match kind {
        crate::addon_manager::OperationKind::Query => {
            ctx.addon_manager
                .execute_addon_query(
                    addon_id,
                    operation,
                    params.as_bytes(),
                    body.pane.as_deref(),
                    if pane_id == 0 { None } else { Some(pane_id) },
                    resolved_cwd.as_deref(),
                )
                .await
        }
        crate::addon_manager::OperationKind::Mutation => {
            ctx.addon_manager
                .execute_addon_mutation(
                    addon_id,
                    operation,
                    params.as_bytes(),
                    body.pane.as_deref(),
                    if pane_id == 0 { None } else { Some(pane_id) },
                    resolved_cwd.as_deref(),
                )
                .await
        }
    };

    // A coded failure (e.g. unknown command, or the addon process crashed) is
    // delivered in the response body instead of as an HTTP 500, so the client
    // can react to `error.code` and the main app is never disrupted.
    let result = match result {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(
                addon_id = %addon_id,
                operation = %operation,
                kind = ?kind,
                error = %e,
                user = %auth.username,
                "addon operation failed"
            );
            return Ok(Json(ApiResponse {
                data: ExecuteAddonOperationResponse {
                    is_final: true,
                    result: String::new(),
                    error: Some(e),
                },
            }));
        }
    };

    tracing::info!(
        addon_id = %addon_id,
        operation = %operation,
        kind = ?kind,
        pane_id = pane_id,
        user = %auth.username,
        "addon operation executed"
    );

    let is_final = result
        .get("is_final")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let payload_str = result.get("payload").and_then(|v| v.as_str()).unwrap_or("");
    let error = parse_addon_error(result.get("error"));

    let payload = if payload_str.is_empty() {
        String::new()
    } else {
        use base64::Engine;
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(payload_str)
            .unwrap_or_default();
        String::from_utf8_lossy(&decoded).to_string()
    };

    Ok(Json(ApiResponse {
        data: ExecuteAddonOperationResponse {
            is_final,
            result: payload,
            error,
        },
    }))
}

/// Merge `session_id` into a JSON object payload (pane operations send JSON).
/// Non-JSON or non-object payloads pass through untouched.
fn inject_session_id(params: Option<&str>, session_id: i32) -> Option<String> {
    let mut value: serde_json::Value = serde_json::from_str(params?).ok()?;
    let object = value.as_object_mut()?;
    object.insert("session_id".to_string(), serde_json::json!(session_id));
    Some(value.to_string())
}

/// Find any pane of `kind` (a qualified pane id) in the same tab as `pane_id`.
/// Used by `focus_existing` behavior — just grab the first one, no params
/// matching.
async fn find_any_pane_of_kind(db: &crate::db::Database, pane_id: i32, kind: &str) -> Option<i32> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let panes = db.list_panes_by_tab(pane.tab_id).await.ok()?;
    panes.iter().find(|p| p.kind.as_str() == kind).map(|p| p.id)
}

/// Look for an existing pane of `kind` (a qualified pane id) in the same tab as
/// `pane_id` whose `extra` data already matches `params` (by comparing noteId for
/// notes panes).
/// Returns the pane id if a match is found, `None` otherwise.
async fn find_existing_pane_for_params(
    db: &crate::db::Database,
    pane_id: i32,
    kind: &str,
    params: &serde_json::Value,
) -> Option<i32> {
    // Resolve the tab for the requesting pane.
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let panes = db.list_panes_by_tab(pane.tab_id).await.ok()?;

    // The note id lives at params.notes.noteId (the standard shape for notes
    // pane launch state).  Only compare when both sides have this key — a
    // pane with no extra yet (newly created, no note loaded) should not match.
    let target_note_id = params.get("notes")?.get("noteId")?.as_str()?;
    if target_note_id.is_empty() {
        return None;
    }

    for p in &panes {
        if p.kind.as_str() != kind {
            continue;
        }
        let existing_note_id = p.extra.get("notes")?.get("noteId")?.as_str()?;
        if existing_note_id == target_note_id {
            return Some(p.id);
        }
    }
    None
}

/// Extract a coded addon error from the SDK response envelope. An empty string
/// or absent field means success (`None`); an object is the structured
/// `AddonError`; a bare string is a legacy add-on-authored error.
fn parse_addon_error(v: Option<&serde_json::Value>) -> Option<crate::addon_manager::AddonError> {
    match v {
        Some(val) if val.is_object() => {
            Some(serde_json::from_value(val.clone()).unwrap_or_else(|_| {
                crate::addon_manager::AddonError::internal("malformed addon error")
            }))
        }
        Some(val) if val.is_string() => {
            let s = val.as_str().unwrap_or("");
            if s.is_empty() {
                None
            } else {
                Some(crate::addon_manager::AddonError::from(s.to_string()))
            }
        }
        _ => None,
    }
}

#[utoipa::path(put, path = "/api/addon/{addon_id}/actions/{action_id}", tag = "addons",
    request_body = UpdateActionBody,
    responses((status = 200), (status = 404))
)]
pub async fn update_action(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((addon_id, action_id)): Path<(String, String)>,
    auth: AuthUser,
    Json(body): Json<UpdateActionBody>,
) -> Result<axum::http::StatusCode> {
    // Action state is addon-owned server state that every client re-renders;
    // writing it is a mutation, so a read-only caller has no business here.
    check_access(&auth, &Permission::Write)?;
    let view: Vec<crate::addon_manager::StatusElement> = body
        .view
        .into_iter()
        .map(|e| crate::addon_manager::StatusElement {
            element_type: e.element_type,
            value: e.value,
            color: e.color,
            data: e.data,
        })
        .collect();

    ctx.addon_manager
        .update_action(
            &addon_id,
            &action_id,
            view,
            &body.options_json.unwrap_or_default(),
            None,
        )
        .await?;

    Ok(axum::http::StatusCode::OK)
}

#[utoipa::path(get, path = "/api/addon/{addon_id}/settings", tag = "addons",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_addon_settings(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(addon_id): Path<String>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    // The settings blob is where addons keep their credentials (the GitHub
    // token among them), so reading it is admin-only — the same bar as writing
    // it in `update_addon_settings`.
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to read addon settings"));
    }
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

    // Notify the addon so settings apply live (no restart needed) — e.g. the
    // terminal addon re-arms its agent detection registry on this event.
    // `settings_changed` is broadcast to every addon process; each addon
    // filters by its own addon_id. Delivery is spawned (the established
    // pattern from `handle_set_cwd`) so a slow addon never stalls the admin's
    // save response.
    let addon_manager = ctx.addon_manager.clone();
    let payload = serde_json::json!({
        "addon_id": addon_id.clone(),
        "settings": body.settings,
    });
    tokio::spawn(async move {
        addon_manager
            .fire_app_event("settings_changed", &payload)
            .await;
    });

    // Settings can carry `pane_variants`; clients refresh the catalog so
    // creation menus and the command palette reflect the effective variants.
    ctx.broadcast_event(
        "addon_variants_changed",
        &serde_json::json!({ "addon_id": addon_id }),
    );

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

    // Hot-load the new addon so it is usable immediately — no restart needed.
    // A failed spawn leaves the install intact; it loads on next restart.
    if let Err(error) = ctx.addon_manager.hot_load_installed_addon(&entry.id).await {
        tracing::warn!(
            addon_id = %entry.id,
            error = %error,
            "addon installed but failed to hot-load; it will load on next server restart"
        );
    }

    ctx.broadcast_event(
        "addon_list_changed",
        &serde_json::json!({
            "action": "installed",
            "addon_id": entry.id,
        }),
    );

    tracing::info!(
        addon_id = %entry.id,
        name = %entry.name,
        source = %entry.source,
        user = %auth.username,
        "addon installed"
    );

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
                "repository": manifest.repository,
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

    // Hot-unload first so the process dies before its files are removed —
    // the uninstall takes effect immediately, no restart needed.
    if let Err(error) = ctx.addon_manager.hot_unload_addon(&addon_id).await {
        tracing::warn!(addon_id = %addon_id, error = %error, "addon was not loaded; skipping unload");
    }

    ctx.registry.uninstall_addon(&addon_id, &ctx.db).await?;

    ctx.broadcast_event(
        "addon_list_changed",
        &serde_json::json!({
            "action": "uninstalled",
            "addon_id": addon_id,
        }),
    );
    // Uninstall removes the addon's managed collections, so clients with the
    // sidebar open must drop them from the grouping immediately.
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));

    tracing::info!(
        addon_id = %addon_id,
        user = %auth.username,
        "addon uninstalled"
    );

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

    // Registry stages and validates the new release before swapping files.
    // Keep the old process running until the replacement has passed startup;
    // hot-load atomically replaces it after successful initialization.
    let entry = ctx.registry.update_addon(&addon_id, &ctx.db).await?;

    if let Err(error) = ctx.addon_manager.hot_load_installed_addon(&entry.id).await {
        tracing::warn!(
            addon_id = %entry.id,
            error = %error,
            "addon updated but failed to hot-load; it will load on next server restart"
        );
    }

    ctx.broadcast_event(
        "addon_list_changed",
        &serde_json::json!({
            "action": "updated",
            "addon_id": entry.id,
        }),
    );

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

#[utoipa::path(get, path = "/api/addon/actions/positions", tag = "addons",
    responses((status = 200, body = ApiResponse<Vec<ActionGroup>>))
)]
pub async fn get_global_positions(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<Vec<ActionGroup>>>> {
    let positions = ctx.db.get_global_positions().await?;
    let addon_metas = ctx.addon_manager.list_addon_meta().await;

    let mut addon_meta_map: std::collections::HashMap<String, AddonMetaBody> =
        std::collections::HashMap::new();
    for m in &addon_metas {
        addon_meta_map.insert(
            m.id.clone(),
            AddonMetaBody {
                id: m.id.clone(),
                name: m.name.clone(),
                version: m.version.clone(),
                description: m.description.clone(),
                author: m.author.clone(),
            },
        );
    }

    // Build manifest metadata lookup: (addon_id, action_id) ->
    // (title, icon, description, default location)
    let mut meta: std::collections::HashMap<(String, String), (String, String, String, String)> =
        std::collections::HashMap::new();
    for meta_entry in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta_entry.id).await {
            for action in &manifest.actions {
                meta.insert(
                    (meta_entry.id.clone(), action.id.clone()),
                    (
                        action.title.clone(),
                        action.icon.clone(),
                        action.description.clone(),
                        action.location.clone(),
                    ),
                );
            }
        }
    }

    let mut current_items: std::collections::HashSet<(String, String, String)> =
        std::collections::HashSet::new();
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
    for ((addon_id, action_id), (_, _, _, default_location)) in &meta {
        let key = (addon_id.clone(), "action".to_string(), action_id.clone());
        if !seen.contains(&key) {
            seen.insert(key);
            // Place new actions at the addon's declared default location, falling
            // back to hidden until the user explicitly places them.
            let location = if default_location.is_empty() {
                "disabled".to_string()
            } else {
                default_location.clone()
            };
            synced.push(crate::db::action_positions::ActionPosition {
                addon_id: addon_id.clone(),
                item_type: "action".to_string(),
                item_id: action_id.clone(),
                location,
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

    let mut groups: std::collections::BTreeMap<String, ActionGroup> =
        std::collections::BTreeMap::new();
    for p in &synced {
        let addon_meta =
            addon_meta_map
                .get(&p.addon_id)
                .cloned()
                .unwrap_or_else(|| AddonMetaBody {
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

#[utoipa::path(put, path = "/api/addon/actions/positions", tag = "addons",
    request_body = UpdateActionPositionsBody,
    responses((status = 200))
)]
pub async fn update_global_positions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<UpdateActionPositionsBody>,
) -> Result<axum::http::StatusCode> {
    let mut incoming: std::collections::HashMap<
        (String, String, String),
        crate::db::action_positions::ActionPosition,
    > = std::collections::HashMap::new();
    for s in &body.positions {
        incoming.insert(
            (s.addon_id.clone(), s.item_type.clone(), s.item_id.clone()),
            crate::db::action_positions::ActionPosition {
                addon_id: s.addon_id.clone(),
                item_type: s.item_type.clone(),
                item_id: s.item_id.clone(),
                location: s.location.clone(),
                sort_order: s.sort_order,
            },
        );
    }

    let existing = ctx.db.get_global_positions().await?;
    let mut merged: Vec<crate::db::action_positions::ActionPosition> = existing
        .into_iter()
        .filter(|p| {
            p.location == "disabled"
                && !incoming.contains_key(&(
                    p.addon_id.clone(),
                    p.item_type.clone(),
                    p.item_id.clone(),
                ))
        })
        .collect();
    merged.extend(incoming.into_values());

    ctx.db.set_global_positions(&merged).await?;

    ctx.broadcast_event("action_positions_changed", &serde_json::json!({}));

    Ok(axum::http::StatusCode::OK)
}

#[utoipa::path(get, path = "/api/addon/actions/positions/effective", tag = "addons",
    responses((status = 200, body = ApiResponse<Vec<EffectiveActionGroup>>))
)]
pub async fn get_effective_positions(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<Vec<EffectiveActionGroup>>>> {
    let items = ctx.db.get_effective_positions().await?;
    let addon_metas = ctx.addon_manager.list_addon_meta().await;

    let mut addon_meta_map: std::collections::HashMap<String, AddonMetaBody> =
        std::collections::HashMap::new();
    for m in &addon_metas {
        addon_meta_map.insert(
            m.id.clone(),
            AddonMetaBody {
                id: m.id.clone(),
                name: m.name.clone(),
                version: m.version.clone(),
                description: m.description.clone(),
                author: m.author.clone(),
            },
        );
    }

    // Build metadata lookup from manifests
    let mut meta: std::collections::HashMap<(String, String), (String, String, String)> =
        std::collections::HashMap::new();
    for meta_entry in &addon_metas {
        if let Some(manifest) = ctx.addon_manager.get_addon_manifest(&meta_entry.id).await {
            for action in &manifest.actions {
                meta.insert(
                    (meta_entry.id.clone(), action.id.clone()),
                    (
                        action.title.clone(),
                        action.icon.clone(),
                        action.description.clone(),
                    ),
                );
            }
        }
    }

    let mut groups: std::collections::BTreeMap<String, EffectiveActionGroup> =
        std::collections::BTreeMap::new();
    for i in &items {
        let addon_meta =
            addon_meta_map
                .get(&i.addon_id)
                .cloned()
                .unwrap_or_else(|| AddonMetaBody {
                    id: i.addon_id.clone(),
                    name: i.addon_id.clone(),
                    version: String::new(),
                    description: String::new(),
                    author: String::new(),
                });
        let group = groups
            .entry(i.addon_id.clone())
            .or_insert(EffectiveActionGroup {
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
        });
    }

    let result: Vec<EffectiveActionGroup> = groups.into_values().collect();

    Ok(Json(ApiResponse { data: result }))
}
