use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, put};
use axum::{Json, Router};
use serde::Deserialize;

use super::api_types::*;
use super::context::AppContext;
use super::helpers::{bad_request, forbidden, not_found, Result};
use super::middleware::AuthUser;
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_collections).post(create_collection))
        .route("/{id}", put(update_collection).delete(delete_collection))
        .route("/{id}/rules", get(get_rules).put(update_rules))
}

/// Auto-register addon-managed collections from loaded manifests and drop the
/// ones whose addon no longer exists.
///
/// For each loaded addon, its `[[collection]]` manifest entries are upserted
/// (with a `[[pane]] collection` fallback that names the collection after its
/// id). Rows are keyed by `<addon_id>:<source_id>` so different addons can
/// declare the same collection id without colliding.
///
/// Two removal paths are covered here:
///   * addons uninstalled via the API stay loaded in the in-memory manager
///     until the server restarts — they are skipped so the collections removed
///     during uninstall are not resurrected on the next sync;
///   * an addon whose folder was deleted directly from the addons directory
///     (bypassing uninstall) is absent from the manager, so its leftover
///     collection rows are pruned below.
///
/// The core addon (`sh.zem.base`) is never uninstallable and is not tracked in
/// the install registry, so it always syncs.
async fn sync_addon_collections(ctx: &AppContext) -> Result<()> {
    let installed: std::collections::HashSet<String> = ctx
        .db
        .get_installed_addons()
        .await?
        .into_iter()
        .map(|a| a.id)
        .collect();

    // Every addon currently loaded by the manager. Collections owned by ids
    // outside this set (folder deleted directly, or the whole addon process
    // vanished) are stale and get pruned after the upserts below.
    let loaded_addons = ctx.addon_manager.entries();
    let active_addon_ids: std::collections::HashSet<String> = loaded_addons
        .iter()
        .map(|entry| entry.manifest.id.clone())
        .collect();

    for entry in loaded_addons.iter() {
        let addon_id = &entry.manifest.id;
        if !crate::addon_manager::AddonManager::is_core_addon(addon_id)
            && !installed.contains(addon_id)
        {
            continue;
        }
        let mut seen = std::collections::HashSet::new();
        let mut items: Vec<(String, String, bool)> = Vec::new();
        for c in &entry.manifest.collection {
            if seen.insert(c.id.clone()) {
                items.push((c.id.clone(), c.name.clone(), c.default_enabled));
            }
        }
        for pane in &entry.manifest.pane {
            if let Some(ref id) = pane.collection {
                if seen.insert(id.clone()) {
                    items.push((id.clone(), id.clone(), true));
                }
            }
        }
        for (source_id, name, default_enabled) in items {
            let display_name = if name.trim().is_empty() {
                source_id.as_str()
            } else {
                name.as_str()
            };
            ctx.db
                .upsert_addon_collection(
                    &entry.manifest.id,
                    &source_id,
                    display_name,
                    default_enabled,
                )
                .await?;
        }
    }

    // Reconcile: collections for addons that are gone (folder deleted directly
    // from the addons dir) would otherwise linger forever. Only prune after
    // the upserts so a still-loaded addon's rows are never touched.
    let pruned = ctx
        .db
        .prune_stale_addon_collections(&active_addon_ids)
        .await?;
    if pruned > 0 {
        tracing::info!(pruned, "pruned collections of addons no longer present");
    }

    Ok(())
}

#[utoipa::path(get, path = "/api/collection", tag = "collections",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn list_collections(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    sync_addon_collections(&ctx).await?;

    let effective = ctx.db.list_effective_collections().await?;
    let rules = ctx.db.all_collection_rules().await?;
    let mut rule_counts: HashMap<String, usize> = HashMap::new();
    for r in &rules {
        *rule_counts.entry(r.collection_id.clone()).or_insert(0) += 1;
    }

    let result: Vec<serde_json::Value> = effective
        .into_iter()
        .map(|c| {
            serde_json::json!({
                "id": c.id,
                "name": c.name,
                "managed_by": c.managed_by,
                "addon_id": c.addon_id,
                "enabled": c.enabled,
                "is_global": c.is_global,
                "rule_count": rule_counts.get(&c.id).copied().unwrap_or(0),
            })
        })
        .collect();

    Ok(Json(ApiResponse {
        data: serde_json::json!(result),
    }))
}

#[utoipa::path(post, path = "/api/collection", tag = "collections",
    request_body = CreateCollectionBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
pub async fn create_collection(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateCollectionBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to create collections"));
    }

    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Err(bad_request("collection name must not be empty"));
    }

    let col = ctx.db.create_user_collection(&name).await?;
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));

    tracing::info!(
        collection_id = col.id,
        name = %col.name,
        user = %auth.username,
        "user collection created"
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "id": col.id,
            "name": col.name,
            "managed_by": "user",
        }),
    }))
}

#[utoipa::path(put, path = "/api/collection/{id}", tag = "collections",
    params(("id" = String, Path, description = "Collection id")),
    request_body = UpdateCollectionBody,
    responses((status = 200), (status = 403), (status = 404))
)]
pub async fn update_collection(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<String>,
    auth: AuthUser,
    Json(body): Json<UpdateCollectionBody>,
) -> Result<StatusCode> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to update collections"));
    }

    let col = ctx
        .db
        .get_collection(&id)
        .await?
        .ok_or_else(|| not_found("collection not found"))?;
    if col.managed_by != "user" {
        if body.name.is_some() {
            return Err(forbidden("Addon-managed collections cannot be renamed"));
        }
    }

    let name = body
        .name
        .as_deref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    ctx.db
        .update_collection(&id, name.as_deref(), body.enabled)
        .await?;
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));

    Ok(StatusCode::OK)
}

#[utoipa::path(delete, path = "/api/collection/{id}", tag = "collections",
    params(("id" = String, Path, description = "Collection id")),
    responses((status = 200), (status = 403), (status = 404))
)]
pub async fn delete_collection(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<String>,
    auth: AuthUser,
) -> Result<StatusCode> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to delete collections"));
    }

    let col = ctx
        .db
        .get_collection(&id)
        .await?
        .ok_or_else(|| not_found("collection not found"))?;
    if col.managed_by != "user" {
        return Err(forbidden("Addon-managed collections cannot be deleted"));
    }

    ctx.db.delete_collection(&id).await?;
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));

    Ok(StatusCode::OK)
}

#[utoipa::path(get, path = "/api/collection/{id}/rules", tag = "collections",
    params(("id" = String, Path, description = "Collection id")),
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn get_rules(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    ctx.db
        .get_collection(&id)
        .await?
        .ok_or_else(|| not_found("collection not found"))?;

    let rules = ctx.db.list_collection_rules(&id).await?;
    let addon_metas: HashMap<String, String> = ctx
        .addon_manager
        .list_addon_meta()
        .await
        .into_iter()
        .map(|a| (a.id, a.name))
        .collect();

    let result: Vec<serde_json::Value> = rules
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "collection_id": r.collection_id,
                "addon_id": r.addon_id,
                "addon_name": addon_metas.get(&r.addon_id).cloned().unwrap_or_else(|| r.addon_id.clone()),
                "match_key": r.match_key,
                "match_value": r.match_value,
                "priority": r.priority,
            })
        })
        .collect();

    Ok(Json(ApiResponse {
        data: serde_json::json!(result),
    }))
}

#[utoipa::path(put, path = "/api/collection/{id}/rules", tag = "collections",
    params(("id" = String, Path, description = "Collection id")),
    request_body = UpdateCollectionRulesBody,
    responses((status = 200), (status = 403), (status = 404))
)]
pub async fn update_rules(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<String>,
    auth: AuthUser,
    Json(body): Json<UpdateCollectionRulesBody>,
) -> Result<StatusCode> {
    if auth.role != UserRole::Admin {
        return Err(forbidden("Admin access required to edit collection rules"));
    }

    let col = ctx
        .db
        .get_collection(&id)
        .await?
        .ok_or_else(|| not_found("collection not found"))?;
    if col.managed_by != "user" {
        return Err(forbidden("Addon-managed collections cannot be configured"));
    }

    let rules: Vec<(String, String, String, Option<i32>)> = body
        .rules
        .into_iter()
        .map(|r| (r.addon_id, r.match_key, r.match_value, None))
        .collect();

    ctx.db.set_collection_rules(&id, &rules).await?;
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));

    Ok(StatusCode::OK)
}

/// Collection resolver: loads rules + addon collection rows once and resolves
/// pane membership for any number of panes.
pub(crate) struct CollectionResolver {
    pub rules: Vec<crate::db::collections::CollectionRule>,
    pub addon_infos: Vec<(String, String, String)>,
    pub pane_collections: std::collections::HashMap<i32, Vec<String>>,
}

impl CollectionResolver {
    pub async fn load(ctx: &AppContext) -> Result<Self> {
        Ok(Self {
            rules: ctx.db.all_collection_rules().await?,
            addon_infos: ctx.db.addon_collection_infos().await?,
            pane_collections: ctx.db.all_pane_collections().await?,
        })
    }

    pub fn resolve(
        &self,
        ctx: &AppContext,
        pane_id: i32,
        pane_kind: &str,
        pane_cwd: Option<&str>,
        pane_name: &str,
        pane_status: &str,
        extra: &serde_json::Value,
        default_collection: Option<&str>,
    ) -> Vec<String> {
        let pane_addon_id = ctx
            .addon_manager
            .entry_for_pane(pane_kind)
            .ok()
            .map(|e| e.manifest.id.clone());
        let explicit: Vec<String> = self
            .pane_collections
            .get(&pane_id)
            .cloned()
            .unwrap_or_default();
        crate::db::collections::resolve_pane_collections(
            pane_kind,
            pane_cwd,
            pane_name,
            pane_status,
            extra,
            default_collection,
            pane_addon_id.as_deref(),
            &self.addon_infos,
            &self.rules,
            &explicit,
        )
    }
}
