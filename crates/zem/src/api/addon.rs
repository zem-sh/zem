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
use crate::addon_manager::{AddonInfo, OperationDispatch, OperationKind, OperationScope};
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
        "operations": manifest.operations.into_iter().map(|operation| {
            let mut item = serde_json::json!({
                "name": operation.name,
                "kind": operation.kind.as_str(),
                "description": operation.description,
                "scope": operation.scope,
                "title": operation.title,
                "icon": operation.icon,
                "params": operation.params.into_iter().map(|param| serde_json::json!({
                    "name": param.name,
                    "type": param.param_type,
                    "title": param.title,
                    "description": param.description,
                    "required": param.required,
                    "default": param.default,
                    "placeholder": param.placeholder,
                    "choices": param.choices.into_iter().map(|choice| serde_json::json!({
                        "value": choice.value,
                        "label": choice.label,
                    })).collect::<Vec<_>>(),
                })).collect::<Vec<_>>(),
            });
            if operation.scope == "pane" {
                item["pane"] = serde_json::json!(operation.pane);
                item["requires_instance"] = serde_json::json!(operation.requires_instance);
            }
            item
        }).collect::<Vec<_>>(),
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

    let (pane_id, session_id, cwd) = resolve_action_target(&ctx, body.target).await?;
    let context = zem_addon_protocol::ExecutionContext {
        caller: Some(auth.caller_context()),
        session_id,
    };
    let result = ctx
        .addon_manager
        .execute_addon_action(
            &addon_id,
            &action_id,
            body.params.unwrap_or_default().as_bytes(),
            pane_id,
            cwd.as_deref(),
            &context,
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
                        let existing = match pane_id {
                            Some(anchor) => find_any_pane_of_kind(&ctx.db, anchor, open_kind).await,
                            None => None,
                        };
                        if let Some(existing) = existing {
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
                        if let (Some(anchor), Some(p)) = (pane_id, params) {
                            if let Some(existing) =
                                find_existing_pane_for_params(&ctx.db, anchor, open_kind, p).await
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

#[derive(Debug)]
struct ResolvedOperationTarget {
    backend_scope: Option<OperationScope>,
    pane: Option<String>,
    pane_id: Option<i32>,
    session_id: Option<i32>,
    cwd: Option<String>,
}

/// Enforce the endpoint's permission, then dispatch the operation to the
/// addon. Queries are read-only (Read); mutations require write access.
async fn execute_addon_operation(
    ctx: &AppContext,
    auth: &AuthUser,
    required: &Permission,
    kind: OperationKind,
    addon_id: &str,
    operation: &str,
    body: ExecuteAddonOperationBody,
) -> Result<Json<ApiResponse<ExecuteAddonOperationResponse>>> {
    check_access(auth, required)?;
    let info = ctx
        .addon_manager
        .get_addon_manifest(addon_id)
        .await
        .ok_or_else(|| super::helpers::not_found("Addon not found"))?;
    let resolved = resolve_operation_target(&ctx.db, &info, kind, operation, body.target).await?;
    let context = zem_addon_protocol::ExecutionContext {
        caller: Some(auth.caller_context()),
        session_id: resolved.session_id,
    };
    let params = body.params.unwrap_or_default();
    let dispatch = match (resolved.backend_scope, resolved.pane.as_deref()) {
        (Some(scope), None) => OperationDispatch::Backend { scope },
        (None, Some(pane)) => OperationDispatch::Pane {
            pane,
            pane_id: resolved.pane_id,
        },
        _ => {
            return Err(super::helpers::internal_error(
                "invalid resolved operation target",
            ))
        }
    };

    let result = ctx
        .addon_manager
        .execute_addon_operation(
            addon_id,
            operation,
            kind,
            params.as_bytes(),
            dispatch,
            resolved.cwd.as_deref(),
            &context,
        )
        .await;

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
        pane_id = ?resolved.pane_id,
        session_id = ?resolved.session_id,
        user = %auth.username,
        "addon operation executed"
    );

    let parsed = match crate::addon_manager::parse_operation_response(&result) {
        Ok(parsed) => parsed,
        Err(error) => {
            return Ok(Json(ApiResponse {
                data: ExecuteAddonOperationResponse {
                    is_final: true,
                    result: String::new(),
                    error: Some(error),
                },
            }))
        }
    };

    Ok(Json(ApiResponse {
        data: ExecuteAddonOperationResponse {
            is_final: parsed.is_final,
            result: parsed.payload,
            error: parsed.error,
        },
    }))
}

async fn resolve_operation_target(
    db: &crate::db::Database,
    info: &AddonInfo,
    kind: OperationKind,
    operation: &str,
    target: AddonOperationTarget,
) -> Result<ResolvedOperationTarget> {
    let named: Vec<_> = info
        .operations
        .iter()
        .filter(|candidate| candidate.kind == kind && candidate.name == operation)
        .collect();
    if named.is_empty() {
        return Err(super::helpers::not_found("Operation not found"));
    }

    match target {
        AddonOperationTarget::Server => {
            if !named.iter().any(|candidate| candidate.scope == "server") {
                return Err(super::helpers::bad_request(
                    "operation scope does not match target",
                ));
            }
            Ok(ResolvedOperationTarget {
                backend_scope: Some(OperationScope::Server),
                pane: None,
                pane_id: None,
                session_id: None,
                cwd: None,
            })
        }
        AddonOperationTarget::Session { session_id } => {
            if session_id <= 0 {
                return Err(super::helpers::bad_request("session_id must be positive"));
            }
            if !named.iter().any(|candidate| candidate.scope == "session") {
                return Err(super::helpers::bad_request(
                    "operation scope does not match target",
                ));
            }
            let session = db
                .get_session(session_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Session not found"))?;
            let cwd = super::helpers::resolve_cwd_from_session(&session);
            Ok(ResolvedOperationTarget {
                backend_scope: Some(OperationScope::Session),
                pane: None,
                pane_id: None,
                session_id: Some(session_id),
                cwd,
            })
        }
        AddonOperationTarget::Pane { pane, pane_id } => {
            if pane.trim().is_empty() {
                return Err(super::helpers::bad_request("pane is required"));
            }
            if !info.panes.iter().any(|declared| declared.id == pane) {
                return Err(super::helpers::bad_request("pane does not belong to addon"));
            }
            let declared = match named
                .iter()
                .find(|candidate| candidate.scope == "pane" && candidate.pane == pane)
            {
                Some(candidate) => *candidate,
                None if named.iter().any(|candidate| candidate.scope == "pane") => {
                    return Err(super::helpers::bad_request(
                        "operation is not declared for this pane",
                    ))
                }
                None => {
                    return Err(super::helpers::bad_request(
                        "operation scope does not match target",
                    ))
                }
            };
            let requires_instance = declared.requires_instance.unwrap_or(true);

            let Some(pane_id) = pane_id else {
                if requires_instance {
                    return Err(super::helpers::bad_request(
                        "pane_id is required for this operation",
                    ));
                }
                return Ok(ResolvedOperationTarget {
                    backend_scope: None,
                    pane: Some(pane),
                    pane_id: None,
                    session_id: None,
                    cwd: None,
                });
            };
            if pane_id <= 0 {
                return Err(super::helpers::bad_request("pane_id must be positive"));
            }
            let stored_pane = db
                .get_pane(pane_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Pane not found"))?;
            if stored_pane.kind != pane {
                return Err(super::helpers::bad_request(
                    "pane kind does not match pane_id",
                ));
            }
            let tab = db
                .get_tab(stored_pane.tab_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Tab not found"))?;
            let session = db
                .get_session(tab.session_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Session not found"))?;
            let cwd = super::helpers::resolve_cwd_from_session(&session);
            Ok(ResolvedOperationTarget {
                backend_scope: None,
                pane: Some(pane),
                pane_id: Some(pane_id),
                session_id: Some(tab.session_id),
                cwd,
            })
        }
    }
}

async fn resolve_action_target(
    ctx: &AppContext,
    target: AddonActionTarget,
) -> Result<(Option<i32>, Option<i32>, Option<String>)> {
    match target {
        AddonActionTarget::Server => Ok((None, None, None)),
        AddonActionTarget::Session { session_id } => {
            if session_id <= 0 {
                return Err(super::helpers::bad_request("session_id must be positive"));
            }
            let session = ctx
                .db
                .get_session(session_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Session not found"))?;
            let cwd = super::helpers::resolve_cwd_from_session(&session);
            Ok((None, Some(session_id), cwd))
        }
        AddonActionTarget::Pane { pane_id } => {
            if pane_id <= 0 {
                return Err(super::helpers::bad_request("pane_id must be positive"));
            }
            let pane = ctx
                .db
                .get_pane(pane_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Pane not found"))?;
            let tab = ctx
                .db
                .get_tab(pane.tab_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Tab not found"))?;
            let session = ctx
                .db
                .get_session(tab.session_id)
                .await?
                .ok_or_else(|| super::helpers::not_found("Session not found"))?;
            let cwd = super::helpers::resolve_cwd_from_session(&session);
            Ok((Some(pane_id), Some(tab.session_id), cwd))
        }
    }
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

#[cfg(test)]
mod operation_target_tests {
    use super::*;
    use crate::addon_manager::{AddonPaneInfo, EventInfo, OperationInfo};
    use crate::db::Database;
    use axum::http::StatusCode;

    fn operation(
        name: &str,
        kind: OperationKind,
        scope: &str,
        pane: &str,
        requires_instance: Option<bool>,
    ) -> OperationInfo {
        OperationInfo {
            name: name.to_string(),
            kind,
            description: String::new(),
            scope: scope.to_string(),
            pane: pane.to_string(),
            requires_instance,
            title: String::new(),
            icon: String::new(),
            params: Vec::new(),
        }
    }

    fn addon_info() -> AddonInfo {
        let pane_id = "com.example.repo:repo";
        AddonInfo {
            id: "com.example.repo".into(),
            name: "repo".into(),
            version: "1.0.0".into(),
            description: String::new(),
            author: String::new(),
            operations: vec![
                operation("refresh", OperationKind::Mutation, "server", "", None),
                operation("status", OperationKind::Query, "session", "", None),
                operation("status", OperationKind::Query, "server", "", None),
                operation(
                    "kind_only",
                    OperationKind::Query,
                    "pane",
                    pane_id,
                    Some(false),
                ),
                operation(
                    "instance",
                    OperationKind::Query,
                    "pane",
                    pane_id,
                    Some(true),
                ),
            ],
            collections: Vec::new(),
            panes: vec![AddonPaneInfo {
                id: pane_id.into(),
                name: "repo".into(),
                variants: Vec::new(),
            }],
            events: Vec::<EventInfo>::new(),
            actions: Vec::new(),
            config: Vec::new(),
        }
    }

    async fn test_db() -> (Database, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "zem-test-operation-target-{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = crate::db::open_database(&path)
            .await
            .expect("open test database");
        (db, path)
    }

    async fn create_session(db: &Database, cwd: Option<&str>) -> (i32, i32) {
        let mut session = crate::Session::new(format!("test-session-{}", uuid::Uuid::new_v4()));
        session.cwd = cwd.map(str::to_string);
        let session = db.upsert_session(&session).await.expect("upsert session");
        let tab = db
            .list_tabs(session.id)
            .await
            .expect("list tabs")
            .into_iter()
            .next()
            .expect("auto-created tab");
        let pane = db
            .upsert_pane(&crate::Pane::new(
                tab.id,
                "com.example.repo:repo".to_string(),
                "Repo".to_string(),
            ))
            .await
            .expect("upsert pane");
        (session.id, pane.id)
    }

    fn status(result: Result<ResolvedOperationTarget>) -> StatusCode {
        match result {
            Ok(_) => panic!("expected an error"),
            Err(error) => error.status,
        }
    }

    fn cleanup(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }

    #[test]
    fn readonly_callers_cannot_invoke_mutations() {
        let auth = AuthUser {
            uuid: "reader".into(),
            username: "reader".into(),
            role: crate::types::UserRole::ReadOnly,
            transport: crate::api::Transport::External,
            credential: None,
            tailnet_login: None,
        };
        assert!(check_access(&auth, &Permission::Read).is_ok());
        assert!(check_access(&auth, &Permission::Write).is_err());
    }

    #[test]
    fn operation_target_rejects_unknown_fields_and_scopes() {
        for raw in [
            r#"{"scope":"server","extra":true}"#,
            r#"{"scope":"session","session_id":1,"extra":true}"#,
            r#"{"scope":"pane","pane":"a:b","extra":true}"#,
            r#"{"scope":"invalid"}"#,
        ] {
            assert!(
                serde_json::from_str::<AddonOperationTarget>(raw).is_err(),
                "accepted invalid target {raw}"
            );
        }
        for raw in [
            r#"{"scope":"server","extra":true}"#,
            r#"{"scope":"session","session_id":1,"extra":true}"#,
            r#"{"scope":"pane","pane_id":1,"extra":true}"#,
        ] {
            assert!(
                serde_json::from_str::<AddonActionTarget>(raw).is_err(),
                "accepted invalid action target {raw}"
            );
        }
    }

    #[tokio::test]
    async fn server_and_session_targets_resolve_without_panes() {
        let (db, path) = test_db().await;
        let info = addon_info();
        let (session_id, _pane_id) = create_session(&db, Some("/tmp/repo")).await;

        let server = resolve_operation_target(
            &db,
            &info,
            OperationKind::Mutation,
            "refresh",
            AddonOperationTarget::Server,
        )
        .await
        .unwrap();
        assert_eq!(server.backend_scope, Some(OperationScope::Server));
        assert_eq!(server.session_id, None);
        assert_eq!(server.cwd, None);

        let server_status = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "status",
            AddonOperationTarget::Server,
        )
        .await
        .unwrap();
        assert_eq!(server_status.backend_scope, Some(OperationScope::Server));
        let session_status = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "status",
            AddonOperationTarget::Session { session_id },
        )
        .await
        .unwrap();
        assert_eq!(session_status.backend_scope, Some(OperationScope::Session));
        assert_eq!(session_status.session_id, Some(session_id));
        assert_eq!(session_status.cwd.as_deref(), Some("/tmp/repo"));

        let missing_session = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "status",
            AddonOperationTarget::Session {
                session_id: 999_999,
            },
        )
        .await;
        assert_eq!(status(missing_session), StatusCode::NOT_FOUND);

        let (no_cwd_session, _) = create_session(&db, None).await;
        let no_cwd = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "status",
            AddonOperationTarget::Session {
                session_id: no_cwd_session,
            },
        )
        .await
        .unwrap();
        assert_eq!(no_cwd.session_id, Some(no_cwd_session));
        assert_eq!(no_cwd.cwd, None);

        cleanup(&path);
    }

    #[tokio::test]
    async fn pane_targets_enforce_instance_requirement_and_kind() {
        let (db, path) = test_db().await;
        let info = addon_info();
        let (session_id, pane_id) = create_session(&db, Some("/tmp/repo")).await;
        let pane = "com.example.repo:repo";

        let kind_only = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "kind_only",
            AddonOperationTarget::Pane {
                pane: pane.into(),
                pane_id: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(kind_only.pane.as_deref(), Some(pane));
        assert_eq!(kind_only.pane_id, None);
        assert_eq!(kind_only.session_id, None);
        assert_eq!(kind_only.cwd, None);

        let missing_instance = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "instance",
            AddonOperationTarget::Pane {
                pane: pane.into(),
                pane_id: None,
            },
        )
        .await;
        assert_eq!(status(missing_instance), StatusCode::BAD_REQUEST);

        let instance = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "instance",
            AddonOperationTarget::Pane {
                pane: pane.into(),
                pane_id: Some(pane_id),
            },
        )
        .await
        .unwrap();
        assert_eq!(instance.pane_id, Some(pane_id));
        assert_eq!(instance.session_id, Some(session_id));
        assert_eq!(instance.cwd.as_deref(), Some("/tmp/repo"));

        let foreign = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "instance",
            AddonOperationTarget::Pane {
                pane: "com.example.other:repo".into(),
                pane_id: Some(pane_id),
            },
        )
        .await;
        assert_eq!(status(foreign), StatusCode::BAD_REQUEST);

        let missing_pane = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "instance",
            AddonOperationTarget::Pane {
                pane: pane.into(),
                pane_id: Some(123_456),
            },
        )
        .await;
        assert_eq!(status(missing_pane), StatusCode::NOT_FOUND);

        let mismatch_scope = resolve_operation_target(
            &db,
            &info,
            OperationKind::Mutation,
            "refresh",
            AddonOperationTarget::Pane {
                pane: pane.into(),
                pane_id: Some(pane_id),
            },
        )
        .await;
        assert_eq!(status(mismatch_scope), StatusCode::BAD_REQUEST);

        let unknown = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "does_not_exist",
            AddonOperationTarget::Server,
        )
        .await;
        assert_eq!(status(unknown), StatusCode::NOT_FOUND);

        cleanup(&path);
    }

    #[tokio::test]
    async fn mismatched_pane_kind_is_rejected() {
        let (db, path) = test_db().await;
        let info = addon_info();
        let (session_id, _) = create_session(&db, Some("/tmp/repo")).await;
        let tab = db
            .list_tabs(session_id)
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        let other_pane = db
            .upsert_pane(&crate::Pane::new(
                tab.id,
                "com.example.repo:other".to_string(),
                "Other".to_string(),
            ))
            .await
            .unwrap();

        let mismatched = resolve_operation_target(
            &db,
            &info,
            OperationKind::Query,
            "instance",
            AddonOperationTarget::Pane {
                pane: "com.example.repo:repo".into(),
                pane_id: Some(other_pane.id),
            },
        )
        .await;
        assert_eq!(status(mismatched), StatusCode::BAD_REQUEST);

        cleanup(&path);
    }
}
