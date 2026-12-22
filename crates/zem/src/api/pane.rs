use axum::extract::{Extension, Path, Query};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{ApiResponse, ListResponse, UpdatePaneBody, UpdatePaneCollectionsBody};
use super::collection::CollectionResolver;
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;
use super::pane_serve::{OriginInfo, PaneServe};

use crate::types::{manual_icon_after_temp_change, Pane, PaneMeta, PaneStatus};

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_panes))
        .route("/{id}", get(get_pane).put(update_pane).delete(delete_pane))
        .route("/{id}/extra", get(get_pane_extra))
        .route("/{id}/status", get(get_pane_status))
        .route(
            "/{id}/serve-origin",
            post(serve_origin).delete(close_serve_origin),
        )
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

/// Open a server-owned HTTP origin for the exact addon that owns `id`.
#[utoipa::path(post, path = "/api/pane/{id}/serve-origin", tag = "panes",
    responses((status = 200, body = ApiResponse<OriginInfo>), (status = 400), (status = 404))
)]
pub async fn serve_origin(
    Extension(serve): Extension<Arc<PaneServe>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    headers: HeaderMap,
) -> Result<Json<ApiResponse<OriginInfo>>> {
    check_access(&auth, &Permission::Write)?;
    let public = serve.public_context(&headers).await;
    let info = serve.open(id, public).await.map_err(|error| {
        if error.contains("not found") {
            not_found(error)
        } else {
            bad_request(error)
        }
    })?;
    Ok(Json(ApiResponse { data: info }))
}

/// Close the server-owned origins for a pane.
#[utoipa::path(delete, path = "/api/pane/{id}/serve-origin", tag = "panes",
    responses((status = 204), (status = 404))
)]
pub async fn close_serve_origin(
    Extension(serve): Extension<Arc<PaneServe>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    serve.close(id).await;
    Ok(StatusCode::NO_CONTENT)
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
    check_access(&auth, &Permission::Read)?;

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
    check_access(&auth, &Permission::Write)?;

    let mut pane = original.clone();
    if let Some(name) = body.name {
        pane.name = name;
    }
    if let Some(icon) = body.icon {
        pane.icon = Some(icon);
    }
    if let Some(icon) = body.temp_icon {
        // The dynamic icon, driven by the pane itself or by its addon. Same
        // rules as an addon's `set_temp_icon`: it wins over the kind's default
        // icon, never over one the user chose, and an empty string clears it.
        let value = if icon.is_empty() { None } else { Some(icon) };
        let default_icon = ctx.addon_manager.default_pane_icon(&pane.kind);
        if let Some(manual) = manual_icon_after_temp_change(
            pane.icon.as_deref(),
            original.temp_icon.as_deref(),
            value.as_deref(),
            default_icon.as_deref(),
        ) {
            pane.icon = manual;
        }
        pane.temp_icon = value;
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
    );

    let event_payload = serde_json::json!({
        "pane_id": pane.id, "tab_id": pane.tab_id, "kind": pane.kind, "name": pane.name,
    });
    // Addons address panes by bare name; clients use the qualified pane id.
    let addon_payload = serde_json::json!({
        "pane_id": pane.id, "tab_id": pane.tab_id, "kind": crate::types::pane_name(&pane.kind), "name": pane.name,
    });
    ctx.addon_manager
        .fire_app_event("pane_updated", &addon_payload)
        .await;
    ctx.broadcast_event("pane_updated", &event_payload);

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
    Extension(serve): Extension<Arc<PaneServe>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    let pane = ctx
        .db
        .get_pane(id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let (pane_kind, tab_id) = (pane.kind, pane.tab_id);

    // Close through the layout engine: it collapses the column, picks the
    // focus successor and broadcasts the new snapshot. Deleting the row here
    // would leave the tab's layout stale for every other client.
    super::layout::close_pane_engine(&ctx, &serve, id, "user").await?;

    // The engine fires the addon-side `pane_deleted`; clients still need the
    // broadcast to refresh their pane queries.
    ctx.broadcast_event(
        "pane_deleted",
        &serde_json::json!({ "pane_id": id, "tab_id": tab_id }),
    );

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
    check_access(&auth, &Permission::Write)?;

    // The engine places the clone, persists it atomically and broadcasts the
    // tab's new layout (and the addon-side `pane_created`).
    let (new_id, _snapshot) = super::layout::clone_pane_engine(&ctx, &auth, id).await?;

    let new_pane = ctx
        .db
        .get_pane(new_id)
        .await?
        .ok_or_else(|| not_found("cloned pane not found"))?;

    ctx.broadcast_event(
        "pane_created",
        &serde_json::json!({
            "pane_id": new_pane.id, "tab_id": new_pane.tab_id, "kind": new_pane.kind, "name": new_pane.name,
        }),
    );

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
    check_access(&auth, &Permission::Read)?;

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
    check_access(&auth, &Permission::Write)?;

    ctx.db.set_pane_collections(id, &body.collections).await?;
    ctx.broadcast_event("collections_changed", &serde_json::json!({}));
    // Clients group panes by the collections resolved into the cached layout
    // snapshot and only refresh it on `pane*` events, so announce the pane as
    // well — otherwise a pin only shows in the sidebar after a reload.
    ctx.broadcast_event(
        "pane_updated",
        &serde_json::json!({ "pane_id": id, "tab_id": pane.tab_id }),
    );

    Ok(StatusCode::OK)
}
