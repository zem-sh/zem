use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{ApiResponse, ListResponse, UpdatePaneBody, UpdatePaneCollectionsBody};
use super::collection::CollectionResolver;
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{get_workspace_id_for_project, get_workspace_id_for_tab, not_found, Result};
use super::middleware::AuthUser;

use crate::addon_manager::CORE_ADDON_ID;
use crate::constant::strings::PANE_KIND_TERMINAL;
use crate::types::{pane_id, Pane, PaneMeta, PaneStatus};

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_panes))
        .route("/{id}", get(get_pane).put(update_pane).delete(delete_pane))
        .route("/{id}/extra", get(get_pane_extra))
        .route("/{id}/status", get(get_pane_status))
        .route("/{id}/clone", post(clone_pane))
        .route(
            "/{id}/collections",
            get(get_pane_collections).put(update_pane_collections),
        )
}

#[derive(Deserialize, IntoParams)]
pub struct PaneQuery {
    pid: Option<i32>,
    tid: Option<i32>,
}

#[utoipa::path(get, path = "/api/pane", tag = "panes",
    params(("pid" = Option<i32>, Query), ("tid" = Option<i32>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<PaneMeta>>))
)]
pub async fn list_panes(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<PaneQuery>,
) -> Result<Json<ApiResponse<ListResponse<PaneMeta>>>> {
    let mut panes = if let Some(tid) = params.tid {
        ctx.db.list_pane_meta_by_tab(tid).await?
    } else if let Some(pid) = params.pid {
        ctx.db.list_pane_meta(pid).await?
    } else {
        Vec::new()
    };

    // A tab/project belongs to exactly one workspace, so resolve it once.
    let list_ws_id = if let Some(tid) = params.tid {
        get_workspace_id_for_tab(&ctx.db, tid).await
    } else if let Some(pid) = params.pid {
        get_workspace_id_for_project(&ctx.db, pid).await
    } else {
        None
    };

    let resolver = CollectionResolver::load(&ctx).await?;
    for pane in &mut panes {
        pane.collections = resolver.resolve(
            &ctx,
            pane.id,
            &pane.kind,
            pane.cwd.as_deref(),
            &pane.name,
            &pane.status.to_string(),
            &pane.extra,
            pane.collection.as_deref(),
            list_ws_id,
        );
    }

    Ok(Json(ApiResponse {
        data: ListResponse { items: panes },
    }))
}

#[utoipa::path(get, path = "/api/pane/{id}/extra", tag = "panes",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn get_pane_extra(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    Ok(Json(ApiResponse { data: pane.extra }))
}

#[utoipa::path(get, path = "/api/pane/{id}/status", tag = "panes",
    responses((status = 200, body = ApiResponse<String>), (status = 404))
)]
pub async fn get_pane_status(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<Json<ApiResponse<String>>> {
    let pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    Ok(Json(ApiResponse {
        data: pane.status.to_string(),
    }))
}

#[utoipa::path(get, path = "/api/pane/{id}", tag = "panes",
    responses((status = 200, body = ApiResponse<Pane>), (status = 404))
)]
pub async fn get_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<Pane>>> {
    let mut pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let ws_id = get_workspace_id_for_tab(&ctx.db, pane.tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Read).await?;
        }
    }

    let resolver = CollectionResolver::load(&ctx).await?;
    pane.collections = resolver.resolve(
        &ctx,
        pane.id,
        &pane.kind,
        pane.cwd.as_deref(),
        &pane.name,
        &pane.status.to_string(),
        &pane.extra,
        pane.collection.as_deref(),
        ws_id,
    );

    Ok(Json(ApiResponse { data: pane }))
}

#[utoipa::path(put, path = "/api/pane/{id}", tag = "panes",
    request_body = UpdatePaneBody,
    responses((status = 200, body = ApiResponse<Pane>), (status = 404))
)]
pub async fn update_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<UpdatePaneBody>,
) -> Result<Json<ApiResponse<Pane>>> {
    let original = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let ws_id = get_workspace_id_for_tab(&ctx.db, original.tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    let mut pane = original.clone();
    if let Some(name) = body.name {
        pane.name = name;
    }
    if let Some(icon) = body.icon {
        pane.icon = Some(icon);
    }
    if let Some(desc) = body.description {
        pane.description = Some(desc);
    }
    if let Some(cwd) = body.cwd {
        pane.cwd = Some(cwd);
    }
    if let Some(status) = body.status {
        pane.status = status.parse().unwrap_or(PaneStatus::Idle);
    }
    if let Some(extra_str) = body.extra {
        if let Ok(extra) = serde_json::from_str(&extra_str) {
            pane.extra = extra;
        }
    }
    if let Some(collection) = body.collection {
        pane.collection = Some(collection);
    }
    if let Some(pinned) = body.pinned {
        pane.pinned = pinned;
    }

    let mut pane = ctx.db.upsert_pane(&pane).await?;
    let ws_id = get_workspace_id_for_tab(&ctx.db, pane.tab_id).await;

    let resolver = CollectionResolver::load(&ctx).await?;
    pane.collections = resolver.resolve(
        &ctx,
        pane.id,
        &pane.kind,
        pane.cwd.as_deref(),
        &pane.name,
        &pane.status.to_string(),
        &pane.extra,
        pane.collection.as_deref(),
        ws_id,
    );

    let event_payload = serde_json::json!({
        "pane_id": pane.id, "tab_id": pane.tab_id, "kind": pane.kind, "name": pane.name, "workspace_id": ws_id,
    });
    // Addons address panes by bare name; clients use the qualified pane id.
    let addon_payload = serde_json::json!({
        "pane_id": pane.id, "tab_id": pane.tab_id, "kind": crate::types::pane_name(&pane.kind), "name": pane.name, "workspace_id": ws_id,
    });
    ctx.addon_manager
        .fire_app_event("pane_updated", &addon_payload)
        .await;
    ctx.broadcast_event("pane_updated", &event_payload, ws_id);

    tracing::info!(
        pane_id = pane.id,
        kind = %pane.kind,
        name = %pane.name,
        user = %auth.username,
        "pane updated"
    );

    Ok(Json(ApiResponse { data: pane }))
}

#[utoipa::path(delete, path = "/api/pane/{id}", tag = "panes",
    responses((status = 204), (status = 404))
)]
pub async fn delete_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    let (pane_kind, tab_id) = match ctx.db.get_pane(id).await {
        Ok(Some(pane)) => (pane.kind, pane.tab_id),
        _ => (pane_id(CORE_ADDON_ID, PANE_KIND_TERMINAL), 0),
    };
    let ws_id = get_workspace_id_for_tab(&ctx.db, tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    let _ = ctx.addon_manager.on_destroy(&pane_kind, id, "user").await;
    ctx.db.delete_pane(id).await?;

    // The layout engine keeps no empty columns around.
    let _ = ctx.db.delete_empty_columns(tab_id).await;

    let event_payload =
        serde_json::json!({ "pane_id": id, "tab_id": tab_id, "workspace_id": ws_id });
    ctx.addon_manager
        .fire_app_event("pane_deleted", &event_payload)
        .await;
    ctx.broadcast_event("pane_deleted", &event_payload, ws_id);

    tracing::info!(
        pane_id = id,
        kind = %pane_kind,
        user = %auth.username,
        "pane deleted"
    );

    Ok(StatusCode::NO_CONTENT)
}

/// Clone a pane into the same tab (duplicate it).
#[utoipa::path(post, path = "/api/pane/{id}/clone", tag = "panes",
    responses((status = 201, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn clone_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    let pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let ws_id = get_workspace_id_for_tab(&ctx.db, pane.tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    let new_id = crate::commands::clone::clone_pane_by_id(&ctx.db, &ctx.addon_manager, id)
        .await
        .map_err(|e| super::helpers::internal_error(format!("Failed to clone pane: {}", e)))?;

    let new_pane = ctx
        .db
        .get_pane(new_id)
        .await?
        .ok_or_else(|| not_found("cloned pane not found"))?;

    let event_payload = serde_json::json!({
        "pane_id": new_pane.id, "tab_id": new_pane.tab_id, "kind": new_pane.kind, "name": new_pane.name, "workspace_id": ws_id,
    });
    // Addons address panes by bare name; clients use the qualified pane id.
    let addon_payload = serde_json::json!({
        "pane_id": new_pane.id, "tab_id": new_pane.tab_id, "kind": crate::types::pane_name(&new_pane.kind), "name": new_pane.name, "workspace_id": ws_id,
    });
    ctx.addon_manager
        .fire_app_event("pane_created", &addon_payload)
        .await;
    ctx.broadcast_event("pane_created", &event_payload, ws_id);

    tracing::info!(
        pane_id = new_pane.id,
        cloned_from = id,
        tab_id = new_pane.tab_id,
        kind = %new_pane.kind,
        user = %auth.username,
        "pane cloned"
    );

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({ "id": new_id }),
        }),
    ))
}

/// Get the explicit per-pane collection assignments (the pinned collections).
#[utoipa::path(get, path = "/api/pane/{id}/collections", tag = "panes",
    responses((status = 200, body = ApiResponse<Vec<String>>), (status = 404))
)]
pub async fn get_pane_collections(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let ws_id = get_workspace_id_for_tab(&ctx.db, pane.tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Read).await?;
        }
    }

    let collections = ctx.db.get_pane_collections(id).await?;
    Ok(Json(ApiResponse {
        data: serde_json::json!(collections),
    }))
}

/// Replace the explicit per-pane collection assignments (pin/unpin).
#[utoipa::path(put, path = "/api/pane/{id}/collections", tag = "panes",
    request_body = UpdatePaneCollectionsBody,
    responses((status = 200), (status = 404))
)]
pub async fn update_pane_collections(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<UpdatePaneCollectionsBody>,
) -> Result<StatusCode> {
    let pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let ws_id = get_workspace_id_for_tab(&ctx.db, pane.tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(&ctx, ws, &auth, &Permission::Write).await?;
        }
    }

    ctx.db.set_pane_collections(id, &body.collections).await?;
    ctx.broadcast_event("collections_changed", &serde_json::json!({}), ws_id);

    Ok(StatusCode::OK)
}
