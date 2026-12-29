use std::sync::Arc;

use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::Serialize;
use serde_json::{json, Value};
use utoipa::ToSchema;

use super::api_types::{
    ApiResponse, LayoutClosePanesBody, LayoutCommandBody, LayoutCreatePaneBody, LayoutFocusBody,
    LayoutMinimizedBody, LayoutMinimizedPanesBody,
};
use super::collection::CollectionResolver;
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, internal_error, not_found, service_unavailable, Result};
use super::middleware::AuthUser;
use super::pane_serve::PaneServe;

use crate::layout::host::{self, LoadedLayout};
use crate::layout::{EngineCommand, HostPaneFlags, Presentation};
use crate::types::PaneMeta;

/// A tab's complete layout state as seen by clients.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct LayoutSnapshot {
    pub tab_id: i32,
    pub layout_type: String,
    pub revision: i64,
    pub document: Value,
    pub presentation: Presentation,
    pub panes: Vec<PaneMeta>,
    pub focused_pane_id: Option<i32>,
}

/// Authoritative focus-only update. Clients merge this into their layout state
/// without paying for a full document, presentation, or collection rebuild.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct LayoutFocusUpdate {
    pub tab_id: i32,
    pub pane_id: i32,
    pub revision: i64,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct LayoutEngineInfo {
    pub id: String,
    pub name: String,
    pub builtin: bool,
}

pub fn router() -> Router<()> {
    Router::new()
        .route("/engines", get(list_engines))
        .route("/{tab_id}", get(get_layout))
        .route("/{tab_id}/pane", post(create_pane))
        .route("/{tab_id}/panes/close", post(close_panes))
        .route("/{tab_id}/panes/minimized", put(set_minimized_panes))
        .route("/{tab_id}/pane/{pane_id}", delete(close_pane))
        .route("/{tab_id}/pane/{pane_id}/minimized", put(set_minimized))
        .route("/{tab_id}/command", post(run_command))
        .route(
            "/pane/{pane_id}/move-to-tab/{tab_id}",
            post(move_pane_to_tab),
        )
        .route("/{tab_id}/focus", post(focus_pane))
}

pub(crate) async fn require_engine(ctx: &AppContext, layout_type: &str) -> Result<()> {
    if host::engine_available(&ctx.addon_manager, layout_type).await {
        Ok(())
    } else if layout_type.contains(':') {
        Err(service_unavailable(format!(
            "layout engine '{layout_type}' is unavailable"
        )))
    } else {
        Err(bad_request(format!(
            "unsupported layout type '{layout_type}'"
        )))
    }
}

async fn snapshot_from_loaded(ctx: &AppContext, loaded: &LoadedLayout) -> Result<LayoutSnapshot> {
    snapshot_from_ready(ctx, loaded, None, None).await
}

async fn snapshot_from_ready(
    ctx: &AppContext,
    loaded: &LoadedLayout,
    presentation: Option<Presentation>,
    resolver: Option<&CollectionResolver>,
) -> Result<LayoutSnapshot> {
    let presentation = match presentation {
        Some(presentation) => presentation,
        None => match host::present_engine(
            &ctx.addon_manager,
            &loaded.tab.layout_type,
            &loaded.document,
            &loaded.flags,
        )
        .await
        {
            Ok(presentation) => presentation,
            Err(_)
                if !host::engine_available(&ctx.addon_manager, &loaded.tab.layout_type).await =>
            {
                host::fallback_present(&loaded.flags)
            }
            Err(e) => return Err(bad_request(e.0)),
        },
    };

    let owned_resolver;
    let resolver = match resolver {
        Some(resolver) => resolver,
        None => {
            owned_resolver = CollectionResolver::load(ctx).await?;
            &owned_resolver
        }
    };
    let mut panes: Vec<PaneMeta> = loaded
        .panes
        .iter()
        .map(|p| PaneMeta::from(p.clone()))
        .collect();
    panes.sort_by_key(|p| {
        presentation
            .order
            .iter()
            .position(|id| *id == p.id)
            .unwrap_or(usize::MAX)
    });
    for pane in &mut panes {
        pane.collections = resolver.resolve(
            ctx,
            pane.id,
            &pane.kind,
            pane.cwd.as_deref(),
            &pane.name,
            &pane.status.to_string(),
            &pane.extra,
            pane.collection.as_deref(),
        );
    }

    let tab = ctx
        .db
        .get_tab(loaded.tab.id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    // Read focus from the fresh tab row: mutations such as create/close
    // update the focused pane in the database after `loaded` was snapshotted,
    // and a stale focus here would be broadcast as authoritative.
    let focused_pane_id = tab.focused_pane_id.filter(|pid| {
        loaded
            .panes
            .iter()
            .any(|p| p.id == *pid && !HostPaneFlags::of(p).minimized)
    });

    Ok(LayoutSnapshot {
        tab_id: loaded.tab.id,
        layout_type: loaded.tab.layout_type.clone(),
        revision: tab.layout_revision,
        document: loaded.document.clone(),
        presentation,
        panes,
        focused_pane_id,
    })
}

fn broadcast_layout(ctx: &AppContext, snapshot: &LayoutSnapshot) {
    ctx.broadcast_event(
        "layout_changed",
        &serde_json::to_value(snapshot).unwrap_or(json!({})),
    );
}

fn broadcast_focus(
    ctx: &AppContext,
    tab_id: i32,
    pane_id: i32,
    revision: i64,
    client_id: Option<&str>,
) {
    let mut payload = json!({
        "tab_id": tab_id,
        "pane_id": pane_id,
        "revision": revision,
    });
    if let Some(client_id) = client_id {
        payload["client_id"] = json!(client_id);
    }
    ctx.broadcast_event("pane_focused", &payload);
}

async fn persist_loaded(
    ctx: &AppContext,
    loaded: &mut LoadedLayout,
    document: Value,
) -> Result<LayoutSnapshot> {
    loaded.document = document;
    loaded.panes = ctx
        .db
        .list_panes_by_tab(loaded.tab.id)
        .await
        .map_err(internal_error)?;
    loaded.flags = loaded
        .panes
        .iter()
        .map(|p| (p.id, HostPaneFlags::of(p)))
        .collect();
    let presentation = host::present_engine(
        &ctx.addon_manager,
        &loaded.tab.layout_type,
        &loaded.document,
        &loaded.flags,
    )
    .await
    .map_err(|e| bad_request(e.0))?;
    host::persist(
        &ctx.db,
        loaded.tab.id,
        &loaded.document,
        &loaded.panes,
        &presentation,
    )
    .await
    .map_err(internal_error)?;
    let resolver = CollectionResolver::load(ctx).await?;
    let snapshot = snapshot_from_ready(ctx, loaded, Some(presentation), Some(&resolver)).await?;
    broadcast_layout(ctx, &snapshot);
    Ok(snapshot)
}

async fn insert_host_pane(
    ctx: &AppContext,
    tab: &crate::types::Tab,
    kind: &str,
    name: &str,
    extra: Value,
) -> Result<crate::types::Pane> {
    let mut pane = crate::Pane::new(tab.id, kind.to_string(), name.to_string());
    pane.extra = extra;
    pane.icon = ctx.addon_manager.default_pane_icon(kind);
    pane.cwd = super::helpers::resolve_tab_cwd(&ctx.db, tab).await;
    ctx.db.upsert_pane(&pane).await.map_err(internal_error)
}

/// Close a pane through the layout host. Shared by HTTP and addon RPC.
pub(crate) async fn close_pane_engine(
    ctx: &AppContext,
    pane_serve: &PaneServe,
    pane_id: i32,
    reason: &str,
) -> Result<LayoutSnapshot> {
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    close_panes_engine(ctx, pane_serve, pane.tab_id, &[pane_id], reason).await
}

async fn close_panes_engine(
    ctx: &AppContext,
    pane_serve: &PaneServe,
    tab_id: i32,
    pane_ids: &[i32],
    reason: &str,
) -> Result<LayoutSnapshot> {
    if pane_ids.is_empty() {
        return Err(bad_request("pane_ids is required"));
    }

    // Validate every id before closing anything, so a bad id cannot leave the
    // tab half-closed.
    let mut panes = Vec::with_capacity(pane_ids.len());
    for pane_id in pane_ids {
        let pane = ctx
            .db
            .get_pane(*pane_id)
            .await?
            .ok_or_else(|| not_found("pane not found"))?;
        if pane.tab_id != tab_id {
            return Err(bad_request("pane does not belong to this tab"));
        }
        panes.push(pane);
    }

    for pane in &panes {
        pane_serve.close(pane.id).await;
        let _ = ctx
            .addon_manager
            .on_destroy(&pane.kind, pane.id, reason)
            .await;
    }

    let _guard = ctx.layout_locks.lock(tab_id).await;
    let mut loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    require_engine(ctx, &loaded.tab.layout_type).await?;

    let focused = loaded.tab.focused_pane_id;
    let presentation = host::present_engine(
        &ctx.addon_manager,
        &loaded.tab.layout_type,
        &loaded.document,
        &loaded.flags,
    )
    .await
    .map_err(|e| bad_request(e.0))?;

    for pane_id in pane_ids {
        if loaded.panes.iter().all(|p| p.id != *pane_id) {
            return Err(not_found("pane not found"));
        }
    }

    let mut document = loaded.document.clone();
    for pane_id in pane_ids {
        document = host::remove_engine(
            &ctx.addon_manager,
            &loaded.tab.layout_type,
            &document,
            *pane_id,
        )
        .await
        .map_err(|e| bad_request(e.0))?;
        sqlx_delete_pane(ctx, *pane_id).await?;
    }

    if focused.is_some_and(|id| pane_ids.contains(&id)) {
        let next_id = focused
            .and_then(|id| presentation.successor(id))
            .filter(|id| !pane_ids.contains(id));
        let next_id = next_id.or_else(|| {
            presentation
                .order
                .iter()
                .copied()
                .find(|id| !pane_ids.contains(id))
        });
        match next_id {
            Some(next_id) => {
                if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab_id, Some(next_id)).await {
                    broadcast_focus(ctx, tab_id, next_id, revision, None);
                }
            }
            None => {
                let _ = ctx.db.set_focused_pane(tab_id, None).await;
            }
        }
    }

    let snapshot = persist_loaded(ctx, &mut loaded, document).await?;
    for pane_id in pane_ids {
        super::notification::broadcast_pane_notifications_gone(&ctx.event_tx, *pane_id);
        ctx.addon_manager
            .fire_app_event(
                "pane_deleted",
                &json!({ "pane_id": pane_id, "tab_id": tab_id }),
            )
            .await;
    }
    Ok(snapshot)
}

async fn sqlx_delete_pane(ctx: &AppContext, pane_id: i32) -> Result<()> {
    sqlx::query("DELETE FROM panes WHERE id = ?1")
        .bind(pane_id)
        .execute(ctx.db.pool())
        .await
        .map_err(internal_error)?;
    Ok(())
}

pub(crate) async fn clone_pane_engine(
    ctx: &AppContext,
    auth: &AuthUser,
    pane_id: i32,
) -> Result<(i32, LayoutSnapshot)> {
    check_access(auth, &Permission::Write)?;
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    if !ctx.addon_manager.has_pane_id(&pane.kind) {
        return Err(bad_request(format!("unknown pane id '{}'", pane.kind)));
    }
    let source = crate::preset::build_preset_pane(&ctx.db, &pane)
        .await
        .map_err(internal_error)?;
    let extra = source
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(json!({}));

    let _guard = ctx.layout_locks.lock(pane.tab_id).await;
    let tab = ctx
        .db
        .get_tab(pane.tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    require_engine(ctx, &tab.layout_type).await?;
    let mut created = insert_host_pane(ctx, &tab, &source.kind, &source.name, extra).await?;
    created.icon = source.icon.clone();
    created.description = source.description.clone();
    created.cwd = source.cwd.clone();
    created.collection = source.collection.clone();
    let created = ctx.db.upsert_pane(&created).await.map_err(internal_error)?;

    let mut loaded = host::load(&ctx.db, tab.id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    let document = host::place_engine(
        &ctx.addon_manager,
        &tab.layout_type,
        &loaded.document,
        created.id,
        &json!({}),
    )
    .await
    .map_err(|e| bad_request(e.0))?;
    if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab.id, Some(created.id)).await {
        broadcast_focus(ctx, tab.id, created.id, revision, None);
    }
    let snapshot = persist_loaded(ctx, &mut loaded, document).await?;
    if !source.collections.is_empty() {
        ctx.db
            .set_pane_collections(created.id, &source.collections)
            .await
            .map_err(internal_error)?;
    }
    ctx.addon_manager
        .fire_app_event(
            "pane_created",
            &json!({
                "pane_id": created.id,
                "tab_id": tab.id,
                "kind": crate::types::pane_name(&created.kind),
                "name": created.name,
                "cwd": created.cwd,
            }),
        )
        .await;
    Ok((created.id, snapshot))
}

pub(crate) async fn switch_tab_engine(
    ctx: &AppContext,
    tab_id: i32,
    layout_type: &str,
) -> Result<LayoutSnapshot> {
    require_engine(ctx, layout_type).await?;
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let mut loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    if loaded.tab.layout_type == layout_type {
        return snapshot_from_loaded(ctx, &loaded).await;
    }
    let document =
        host::document_for_engine_switch(&ctx.db, Some(&ctx.addon_manager), &loaded, layout_type)
            .await
            .map_err(|e| bad_request(e.0))?;
    ctx.db
        .set_tab_layout_type(tab_id, layout_type)
        .await
        .map_err(internal_error)?;
    loaded.tab.layout_type = layout_type.to_string();
    persist_loaded(ctx, &mut loaded, document).await
}

// ─── Handlers ──────────────────────────────────────────────────────────────

#[utoipa::path(get, path = "/api/layout/engines", tag = "layout",
    responses((status = 200, body = ApiResponse<Vec<LayoutEngineInfo>>))
)]
pub async fn list_engines(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<Vec<LayoutEngineInfo>>>> {
    check_access(&auth, &Permission::Read)?;
    let mut engines = vec![
        LayoutEngineInfo {
            id: crate::layout::LAYOUT_TYPE_TILING.into(),
            name: "Tiling".into(),
            builtin: true,
        },
        LayoutEngineInfo {
            id: crate::layout::LAYOUT_TYPE_FLOATING.into(),
            name: "Floating desktop".into(),
            builtin: true,
        },
    ];
    engines.extend(
        ctx.addon_manager
            .list_layouts()
            .into_iter()
            .map(|(id, name)| LayoutEngineInfo {
                id,
                name,
                builtin: false,
            }),
    );
    Ok(Json(ApiResponse { data: engines }))
}

#[utoipa::path(get, path = "/api/layout/{tab_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn get_layout(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    check_access(&auth, &Permission::Read)?;
    let loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(|e| {
            if e.to_string().contains("not found") {
                not_found("tab not found")
            } else {
                internal_error(e)
            }
        })?;
    if !host::engine_available(&ctx.addon_manager, &loaded.tab.layout_type).await
        && !loaded.tab.layout_type.contains(':')
    {
        return Err(bad_request(format!(
            "unsupported layout type '{}'",
            loaded.tab.layout_type
        )));
    }
    let snapshot = snapshot_from_loaded(&ctx, &loaded).await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

#[utoipa::path(post, path = "/api/layout/{tab_id}/pane", tag = "layout",
    request_body = LayoutCreatePaneBody,
    responses((status = 201, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn create_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutCreatePaneBody>,
) -> Result<(StatusCode, Json<ApiResponse<LayoutSnapshot>>)> {
    check_access(&auth, &Permission::Write)?;
    if !ctx.addon_manager.has_pane_id(&body.kind) {
        return Err(bad_request(format!("unknown pane id '{}'", body.kind)));
    }
    let extra = body
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(json!({}));
    let mut hint = body.hint.clone().unwrap_or(json!({}));
    if let Some(width) = body.width {
        hint["width"] = json!(width);
    }
    if let Some(after) = body.after_pane_id {
        hint["after_pane_id"] = json!(after);
    }
    if let Some(split_from) = body.split_from {
        hint["split_from"] = json!(split_from);
    }
    let snapshot = create_pane_engine(
        &ctx,
        tab_id,
        &body.kind,
        body.name.as_deref().unwrap_or(""),
        extra,
        hint,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(ApiResponse { data: snapshot })))
}

/// Insert a pane into a tab and place it through the tab's layout engine.
/// Shared by the HTTP API and the narrow `create_tab` host command.
pub(crate) async fn create_pane_engine(
    ctx: &Arc<AppContext>,
    tab_id: i32,
    kind: &str,
    name: &str,
    extra: Value,
    hint: Value,
) -> Result<LayoutSnapshot> {
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let tab = ctx
        .db
        .get_tab(tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    require_engine(ctx, &tab.layout_type).await?;

    let created = insert_host_pane(ctx, &tab, kind, name, extra).await?;

    let mut loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    let document = host::place_engine(
        &ctx.addon_manager,
        &tab.layout_type,
        &loaded.document,
        created.id,
        &hint,
    )
    .await
    .map_err(|e| bad_request(e.0))?;

    if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab_id, Some(created.id)).await {
        broadcast_focus(ctx, tab_id, created.id, revision, None);
    }
    let snapshot = persist_loaded(ctx, &mut loaded, document).await?;
    ctx.addon_manager
        .fire_app_event(
            "pane_created",
            &json!({
                "pane_id": created.id,
                "tab_id": tab_id,
                "kind": crate::types::pane_name(&created.kind),
                "name": created.name,
                "cwd": created.cwd,
            }),
        )
        .await;
    Ok(snapshot)
}

#[utoipa::path(delete, path = "/api/layout/{tab_id}/pane/{pane_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn close_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(serve): Extension<Arc<PaneServe>>,
    Path((_tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    check_access(&auth, &Permission::Write)?;
    let snapshot = close_pane_engine(&ctx, &serve, pane_id, "user").await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

#[utoipa::path(post, path = "/api/layout/{tab_id}/panes/close", tag = "layout",
    request_body = LayoutClosePanesBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn close_panes(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(serve): Extension<Arc<PaneServe>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutClosePanesBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    check_access(&auth, &Permission::Write)?;
    let snapshot = close_panes_engine(&ctx, &serve, tab_id, &body.pane_ids, "user").await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

#[utoipa::path(post, path = "/api/layout/{tab_id}/command", tag = "layout",
    request_body = LayoutCommandBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn run_command(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutCommandBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    check_access(&auth, &Permission::Write)?;
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let mut loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    require_engine(&ctx, &loaded.tab.layout_type).await?;
    let document = host::apply_engine(
        &ctx.addon_manager,
        &loaded.tab.layout_type,
        &loaded.document,
        &loaded.flags,
        &EngineCommand {
            op: body.op,
            payload: body.payload.unwrap_or(json!({})),
        },
    )
    .await
    .map_err(|e| bad_request(e.0))?;
    let snapshot = persist_loaded(&ctx, &mut loaded, document).await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

#[utoipa::path(put, path = "/api/layout/{tab_id}/pane/{pane_id}/minimized", tag = "layout",
    request_body = LayoutMinimizedBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn set_minimized(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
    Json(body): Json<LayoutMinimizedBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    check_access(&auth, &Permission::Write)?;
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let mut loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    require_engine(&ctx, &loaded.tab.layout_type).await?;
    if loaded.panes.iter().all(|p| p.id != pane_id) {
        return Err(not_found("pane not found in tab"));
    }
    let flags = HostPaneFlags {
        minimized: body.minimized,
    };
    ctx.db
        .set_pane_layout_state(pane_id, &flags.to_json())
        .await
        .map_err(internal_error)?;

    let document = if body.minimized {
        host::remove_engine(
            &ctx.addon_manager,
            &loaded.tab.layout_type,
            &loaded.document,
            pane_id,
        )
        .await
        .map_err(|e| bad_request(e.0))?
    } else {
        host::place_engine(
            &ctx.addon_manager,
            &loaded.tab.layout_type,
            &loaded.document,
            pane_id,
            &json!({ "restore": true }),
        )
        .await
        .map_err(|e| bad_request(e.0))?
    };

    if body.minimized && loaded.tab.focused_pane_id == Some(pane_id) {
        let presentation = host::present_engine(
            &ctx.addon_manager,
            &loaded.tab.layout_type,
            &loaded.document,
            &loaded.flags,
        )
        .await
        .ok();
        let next = presentation
            .and_then(|p| p.successor(pane_id))
            .filter(|id| {
                loaded.panes.iter().any(|p| {
                    p.id == *id && p.id != pane_id && !HostPaneFlags::of(p).minimized
                })
            });
        match next {
            Some(next) => {
                if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab_id, Some(next)).await {
                    broadcast_focus(&ctx, tab_id, next, revision, None);
                }
            }
            None => {
                let _ = ctx.db.set_focused_pane(tab_id, None).await;
            }
        }
    }

    if !body.minimized {
        let focus_valid = loaded.tab.focused_pane_id.is_some_and(|id| {
            loaded.panes.iter().any(|p| {
                p.id == id && (!HostPaneFlags::of(p).minimized || id == pane_id)
            })
        });
        if !focus_valid {
            if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab_id, Some(pane_id)).await {
                broadcast_focus(&ctx, tab_id, pane_id, revision, None);
            }
        }
    }

    let snapshot = persist_loaded(&ctx, &mut loaded, document).await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

#[utoipa::path(put, path = "/api/layout/{tab_id}/panes/minimized", tag = "layout",
    request_body = LayoutMinimizedPanesBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn set_minimized_panes(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutMinimizedPanesBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    check_access(&auth, &Permission::Write)?;
    if body.pane_ids.is_empty() {
        return Err(bad_request("pane_ids is required"));
    }
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let mut loaded = host::load(&ctx.db, tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    require_engine(&ctx, &loaded.tab.layout_type).await?;

    let mut document = loaded.document.clone();
    for pane_id in &body.pane_ids {
        if loaded.panes.iter().all(|p| p.id != *pane_id) {
            return Err(not_found("pane not found in tab"));
        }
        let flags = HostPaneFlags {
            minimized: body.minimized,
        };
        ctx.db
            .set_pane_layout_state(*pane_id, &flags.to_json())
            .await
            .map_err(internal_error)?;
        document = if body.minimized {
            host::remove_engine(
                &ctx.addon_manager,
                &loaded.tab.layout_type,
                &document,
                *pane_id,
            )
            .await
            .map_err(|e| bad_request(e.0))?
        } else {
            host::place_engine(
                &ctx.addon_manager,
                &loaded.tab.layout_type,
                &document,
                *pane_id,
                &json!({ "restore": true }),
            )
            .await
            .map_err(|e| bad_request(e.0))?
        };
    }

    if body.minimized
        && loaded
            .tab
            .focused_pane_id
            .is_some_and(|id| body.pane_ids.contains(&id))
    {
        let presentation = host::present_engine(
            &ctx.addon_manager,
            &loaded.tab.layout_type,
            &loaded.document,
            &loaded.flags,
        )
        .await
        .ok();
        if let Some(focused) = loaded.tab.focused_pane_id {
            let next = presentation.and_then(|p| {
                p.order
                    .iter()
                    .copied()
                    .find(|id| *id != focused && !body.pane_ids.contains(id))
                    .or_else(|| {
                        p.successor(focused)
                            .filter(|id| !body.pane_ids.contains(id))
                    })
            });
            match next {
                Some(next) => {
                    if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab_id, Some(next)).await {
                        broadcast_focus(&ctx, tab_id, next, revision, None);
                    }
                }
                None => {
                    let _ = ctx.db.set_focused_pane(tab_id, None).await;
                }
            }
        }
    }

    if !body.minimized {
        let focus_valid = loaded.tab.focused_pane_id.is_some_and(|id| {
            loaded.panes.iter().any(|p| {
                p.id == id && (!HostPaneFlags::of(p).minimized || body.pane_ids.contains(&p.id))
            })
        });
        if !focus_valid {
            if let Some(first) = body
                .pane_ids
                .iter()
                .copied()
                .find(|id| loaded.panes.iter().any(|p| p.id == *id))
            {
                if let Ok(Some(revision)) = ctx.db.set_focused_pane(tab_id, Some(first)).await {
                    broadcast_focus(&ctx, tab_id, first, revision, None);
                }
            }
        }
    }

    let snapshot = persist_loaded(&ctx, &mut loaded, document).await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

#[utoipa::path(post, path = "/api/layout/pane/{pane_id}/move-to-tab/{tab_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<Value>), (status = 404))
)]
pub async fn move_pane_to_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((pane_id, tab_id)): Path<(i32, i32)>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<Value>>> {
    check_access(&auth, &Permission::Write)?;
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let source_tab_id = pane.tab_id;
    if source_tab_id == tab_id {
        return Ok(Json(ApiResponse {
            data: json!({
                "pane_id": pane_id,
                "source_tab_id": source_tab_id,
                "target_tab_id": tab_id
            }),
        }));
    }
    let _guards = ctx.layout_locks.lock_all(&[source_tab_id, tab_id]).await;

    let mut source = host::load(&ctx.db, source_tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    require_engine(&ctx, &source.tab.layout_type).await?;
    let source_focused = source.tab.focused_pane_id;
    // Moving the focused pane away leaves the source tab needing a successor,
    // chosen from the source's visible order before the pane is removed.
    let source_successor = if source_focused == Some(pane_id) {
        let remaining: Vec<i32> = source
            .panes
            .iter()
            .filter(|p| p.id != pane_id)
            .map(|p| p.id)
            .collect();
        let presentation = host::present_engine(
            &ctx.addon_manager,
            &source.tab.layout_type,
            &source.document,
            &source.flags,
        )
        .await
        .ok();
        presentation.and_then(|p| {
            p.successor(pane_id)
                .filter(|id| remaining.contains(id))
                .or_else(|| p.order.iter().copied().find(|id| remaining.contains(id)))
        })
    } else {
        None
    };
    let source_document = host::remove_engine(
        &ctx.addon_manager,
        &source.tab.layout_type,
        &source.document,
        pane_id,
    )
    .await
    .map_err(|e| bad_request(e.0))?;

    let (source_tab_id, target_tab_id) = ctx
        .db
        .move_pane_row_to_tab(pane_id, tab_id)
        .await
        .map_err(internal_error)?;

    if source_focused == Some(pane_id) {
        match source_successor {
            Some(next_id) => {
                if let Ok(Some(revision)) =
                    ctx.db.set_focused_pane(source_tab_id, Some(next_id)).await
                {
                    broadcast_focus(&ctx, source_tab_id, next_id, revision, None);
                }
            }
            None => {
                let _ = ctx.db.set_focused_pane(source_tab_id, None).await;
            }
        }
    }

    persist_loaded(&ctx, &mut source, source_document).await?;

    let mut target = host::load(&ctx.db, target_tab_id, Some(&ctx.addon_manager))
        .await
        .map_err(internal_error)?;
    require_engine(&ctx, &target.tab.layout_type).await?;
    let target_document = host::place_engine(
        &ctx.addon_manager,
        &target.tab.layout_type,
        &target.document,
        pane_id,
        &json!({}),
    )
    .await
    .map_err(|e| bad_request(e.0))?;
    // A tab that had no visible focused pane (empty, or its focus pointed at
    // a pane that left) adopts the moved pane; otherwise its focus is kept.
    let target_has_focus = target.tab.focused_pane_id.is_some_and(|id| {
        target
            .panes
            .iter()
            .any(|p| p.id == id && !HostPaneFlags::of(p).minimized)
    });
    if !target_has_focus {
        let _ = ctx.db.set_focused_pane(target_tab_id, Some(pane_id)).await;
    }
    persist_loaded(&ctx, &mut target, target_document).await?;

    Ok(Json(ApiResponse {
        data: json!({
            "pane_id": pane_id,
            "source_tab_id": source_tab_id,
            "target_tab_id": target_tab_id
        }),
    }))
}

#[utoipa::path(post, path = "/api/layout/{tab_id}/focus", tag = "layout",
    request_body = LayoutFocusBody,
    responses((status = 200, body = ApiResponse<LayoutFocusUpdate>), (status = 404))
)]
pub async fn focus_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutFocusBody>,
) -> Result<Json<ApiResponse<LayoutFocusUpdate>>> {
    check_access(&auth, &Permission::Write)?;
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let pane = ctx
        .db
        .get_pane(body.pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found in tab"))?;
    if pane.tab_id != tab_id {
        return Err(not_found("pane not found in tab"));
    }
    if HostPaneFlags::of(&pane).minimized {
        return Err(bad_request("cannot focus a minimized pane"));
    }
    let Some(update) = ctx
        .db
        .focus_pane(tab_id, body.pane_id)
        .await
        .map_err(internal_error)?
    else {
        return Err(not_found("pane not found in tab"));
    };

    if update.cleared_done {
        ctx.broadcast_event(
            "pane_updated",
            &json!({ "pane_id": body.pane_id, "tab_id": tab_id }),
        );
    }
    super::notification::broadcast_notifications_removed(
        &ctx.event_tx,
        &update.removed_notifications,
    );
    if update.changed {
        let client_id = body
            .client_id
            .as_deref()
            .filter(|id| !id.is_empty() && id.len() <= 128);
        broadcast_focus(&ctx, tab_id, body.pane_id, update.revision, client_id);
    }

    Ok(Json(ApiResponse {
        data: LayoutFocusUpdate {
            tab_id,
            pane_id: body.pane_id,
            revision: update.revision,
        },
    }))
}
