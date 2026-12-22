use std::sync::Arc;

use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::Serialize;
use utoipa::ToSchema;

use super::api_types::{
    ApiResponse, LayoutCreatePaneBody, LayoutDropBody, LayoutFocusBody, LayoutPaneStateBody,
    LayoutResizeColumnBody, LayoutResizePaneBody, LayoutSplitPaneBody,
};
use super::collection::CollectionResolver;
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, internal_error, not_found, Result};
use super::middleware::AuthUser;
use super::pane_serve::PaneServe;

use crate::layout::tiling;
use crate::layout::{
    DropTarget, DropZone, FloatRect, LayoutDiff, LayoutError, LayoutResult, MoveDirection,
    TabLayout,
};
use crate::types::{Column, PaneMeta};

/// A tab's complete layout state as seen by clients. Mutations return this so
/// the caller can apply the new state without a refetch; it is also broadcast
/// to other clients via the `layout_changed` event.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct LayoutSnapshot {
    pub tab_id: i32,
    pub layout_type: String,
    /// The tab's layout revision when this snapshot was taken. Every layout
    /// write bumps it in the same transaction, so a client that already
    /// applied a higher revision can drop this one.
    pub revision: i64,
    pub columns: Vec<Column>,
    pub panes: Vec<PaneMeta>,
    pub focused_pane_id: Option<i32>,
}

pub fn router() -> Router<()> {
    Router::new()
        .route("/{tab_id}", get(get_layout))
        .route("/{tab_id}/pane", post(create_pane))
        .route("/{tab_id}/pane/{pane_id}/split", post(split_pane))
        .route("/{tab_id}/pane/{pane_id}", delete(close_pane))
        .route("/{tab_id}/pane/{pane_id}", put(resize_pane))
        .route("/{tab_id}/pane/{pane_id}/state", put(set_pane_state))
        .route("/{tab_id}/pane/{pane_id}/raise", post(raise_pane))
        .route("/{tab_id}/pane/{pane_id}/move/{direction}", post(move_pane))
        .route("/pane/{pane_id}/move-to-tab/{tab_id}", post(move_pane_to_tab))
        .route("/{tab_id}/column/{column_id}", put(resize_column))
        .route("/{tab_id}/drop", post(drop_pane))
        .route("/{tab_id}/focus", post(focus_pane))
}

/// An engine mutation: mutate the tab's layout and describe what changed.
type LayoutOp = Box<dyn FnOnce(&mut TabLayout) -> LayoutResult<(LayoutDiff, Option<i32>)> + Send>;

// ─── Shared helpers ────────────────────────────────────────────────────────

async fn require_tab_access(
    auth: &AuthUser,
    permission: Permission,
) -> Result<()> {
    check_access(auth, &permission)?;
    Ok(())
}

async fn snapshot_from_layout(
    ctx: &AppContext,
    layout: &TabLayout,
) -> Result<LayoutSnapshot> {
    let tab = ctx
        .db
        .get_tab(layout.tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;

    let mut columns = layout.columns.clone();
    columns.sort_by_key(|c| c.position);

    let resolver = CollectionResolver::load(ctx).await?;
    let mut panes: Vec<PaneMeta> = layout.panes.iter().map(|p| PaneMeta::from(p.clone())).collect();
    // Order panes by their column's position, then by row. Panes not tied to
    // any column (e.g. from a future floating engine) sort last.
    let col_pos: std::collections::HashMap<i32, u32> =
        columns.iter().map(|c| (c.id, c.position)).collect();
    panes.sort_by_key(|p| {
        let pos = p
            .column_id
            .and_then(|cid| col_pos.get(&cid).copied())
            .unwrap_or(u32::MAX);
        (pos, p.row_idx)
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
            pane.collection.as_deref()
        );
    }

    // The tab owns its focus; a stale id may survive a pane that moved away,
    // and a minimized pane is out of the layout, so focus never points at one.
    // The id stays stored, so the pane is focused again when it comes back.
    let focused_pane_id = tab.focused_pane_id.filter(|pid| {
        layout.panes.iter().any(|p| {
            p.id == *pid && !crate::layout::PaneLayoutState::read(&p.layout_state).minimized
        })
    });

    Ok(LayoutSnapshot {
        tab_id: layout.tab_id,
        layout_type: tab.layout_type,
        revision: tab.layout_revision,
        columns,
        panes,
        focused_pane_id,
    })
}

fn broadcast_layout(ctx: &AppContext, snapshot: &LayoutSnapshot) {
    let payload = serde_json::json!({
        "tab_id": snapshot.tab_id,
        "layout_type": snapshot.layout_type,
        "revision": snapshot.revision,
        "columns": snapshot.columns,
        "panes": snapshot.panes,
        "focused_pane_id": snapshot.focused_pane_id,
    });
    ctx.broadcast_event("layout_changed", &payload);
}

async fn emit_addon_events(
    ctx: &AppContext,
    layout: &TabLayout,
    diff: &LayoutDiff,
    pane_map: &std::collections::HashMap<i32, i32>,
    tab_id: i32,
) {
    for pane in &diff.panes_to_insert {
        let pid = pane_map.get(&pane.id).copied().unwrap_or(pane.id);
        ctx.addon_manager
            .fire_app_event(
                "pane_created",
                &serde_json::json!({
                    "pane_id": pid,
                    "tab_id": tab_id,
                    "kind": crate::types::pane_name(&pane.kind),
                    "name": pane.name,
                    "cwd": pane.cwd,
                }),
            )
            .await;
    }
    for pid in &diff.pane_ids_to_update {
        if let Some(pane) = layout.panes.iter().find(|p| p.id == *pid) {
            ctx.addon_manager
                .fire_app_event(
                    "pane_updated",
                    &serde_json::json!({
                        "pane_id": pane.id, "tab_id": tab_id, "kind": crate::types::pane_name(&pane.kind), "name": pane.name, }),
                )
                .await;
        }
    }
    for pid in &diff.pane_ids_to_delete {
        ctx.addon_manager
            .fire_app_event(
                "pane_deleted",
                &serde_json::json!({ "pane_id": pid, "tab_id": tab_id }),
            )
            .await;
    }
}

/// Apply an engine mutation to a tab and return the new snapshot.
///
/// The tab lock spans the whole read-modify-write: two clients mutating the
/// same tab concurrently would otherwise each save a layout computed from a
/// stale read, and the second save would resurrect state the first replaced.
///
/// `leaves_layout` names a pane the mutation may take out of the layout: when
/// the tab had it focused, focus moves to the pane nearest to where it sat —
/// the same successor closing uses.
async fn apply_mutation(
    ctx: &AppContext,
    auth: &AuthUser,
    tab_id: i32,
    op: LayoutOp,
    leaves_layout: Option<i32>,
) -> Result<(LayoutSnapshot, Option<i32>)> {
    require_tab_access(auth, Permission::Write).await?;

    let (snapshot, new_pane_id, layout, diff, pane_map) = {
        let _guard = ctx.layout_locks.lock(tab_id).await;

        let tab = ctx
            .db
            .get_tab(tab_id)
            .await?
            .ok_or_else(|| not_found("tab not found"))?;

        if !crate::layout::is_supported(&tab.layout_type) {
            return Err(bad_request(format!(
                "unsupported layout type '{}'",
                tab.layout_type
            )));
        }

        let mut layout = ctx.db.load_tab_layout(tab_id).await.map_err(internal_error)?;
        // Where a pane the mutation may take out of the layout sits now, so
        // focus can move to its nearest neighbour if the tab had it focused.
        let leaving = leaves_layout.and_then(|id| {
            if tab.focused_pane_id != Some(id) {
                return None;
            }
            let pane = layout.pane(id)?;
            let col_pos = pane.column_id.and_then(|cid| layout.column_position(cid));
            Some((id, col_pos, pane.row_idx))
        });
        let (mut diff, temp_pane_id) =
            op(&mut layout).map_err(|e: LayoutError| bad_request(e.0))?;

        // Mirror pane.rs creation behavior for brand-new panes: apply the
        // addon's default icon and resolve the session's working directory
        // server-side. The engine hands back a *copy* of the new pane in the
        // diff, so both copies have to be updated — otherwise the inserted row
        // keeps the blank defaults while the snapshot advertises the resolved
        // ones.
        if let Some(temp_id) = temp_pane_id {
            if let Some(kind) = layout.pane(temp_id).map(|p| p.kind.clone()) {
                let icon = ctx.addon_manager.default_pane_icon(&kind);
                let cwd = super::helpers::resolve_session_cwd(&ctx.db, tab.session_id).await;
                if let Some(pane) = layout.pane_mut(temp_id) {
                    if pane.icon.is_none() {
                        pane.icon = icon.clone();
                    }
                    if pane.cwd.is_none() {
                        pane.cwd = cwd.clone();
                    }
                }
                if let Some(inserted) = diff.panes_to_insert.iter_mut().find(|p| p.id == temp_id)
                {
                    if inserted.icon.is_none() {
                        inserted.icon = icon;
                    }
                    if inserted.cwd.is_none() {
                        inserted.cwd = cwd;
                    }
                }
            }
        }

        let pane_map = ctx
            .db
            .save_tab_layout(&mut layout, &diff)
            .await
            .map_err(internal_error)?;

        // Focus the newly created pane (create/split), matching the client's UX.
        let new_pane_id = temp_pane_id.and_then(|t| pane_map.get(&t).copied());
        if let Some(pid) = new_pane_id {
            if let Err(e) = ctx.db.set_focused_pane(tab_id, Some(pid)).await {
                tracing::warn!("failed to focus new pane {}: {}", pid, e);
            }
            ctx.broadcast_event(
                "pane_focused",
                &serde_json::json!({ "pane_id": pid }),
            );
        }

        // A pane the mutation took out of the layout hands focus to the pane
        // nearest to where it sat — the one that slides into its slot, or the
        // closest neighbour across columns — exactly as closing it does.
        if let Some((pane_id, col_pos, row_idx)) = leaving {
            let hidden = |p: &crate::types::Pane| {
                crate::layout::PaneLayoutState::read(&p.layout_state).minimized
            };
            if layout.pane(pane_id).is_some_and(hidden) {
                let next_id = col_pos
                    .and_then(|pos| tiling::nearest_pane(&layout, pos, row_idx))
                    .filter(|id| layout.pane(*id).is_some_and(|p| !hidden(p)))
                    .or_else(|| layout.panes.iter().find(|p| !hidden(p)).map(|p| p.id));
                if let Some(next_id) = next_id {
                    if let Err(e) = ctx.db.set_focused_pane(tab_id, Some(next_id)).await {
                        tracing::warn!("failed to refocus after minimize: {}", e);
                    }
                    ctx.broadcast_event(
                        "pane_focused",
                        &serde_json::json!({ "pane_id": next_id }),
                    );
                }
            }
        }

        let snapshot = snapshot_from_layout(ctx, &layout).await?;
        broadcast_layout(ctx, &snapshot);
        (snapshot, new_pane_id, layout, diff, pane_map)
    };

    // Addon notifications run after the lock is released: an addon may call
    // back into the layout API while handling the event.
    emit_addon_events(ctx, &layout, &diff, &pane_map, tab_id).await;
    Ok((snapshot, new_pane_id))
}

/// Run an engine mutation and return the new snapshot as the HTTP response.
async fn run_mutation(
    ctx: &AppContext,
    auth: &AuthUser,
    tab_id: i32,
    op: LayoutOp,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    let (snapshot, _) = apply_mutation(ctx, auth, tab_id, op, None).await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

/// Duplicate a pane into its own tab through the layout engine, so the clone
/// lands in a fresh rightmost column and every client converges on the
/// `layout_changed` broadcast. Returns the clone's id and the new snapshot.
pub(crate) async fn clone_pane_engine(
    ctx: &AppContext,
    auth: &AuthUser,
    pane_id: i32,
) -> Result<(i32, LayoutSnapshot)> {
    require_tab_access(auth, Permission::Write).await?;
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    if !ctx.addon_manager.has_pane_id(&pane.kind) {
        return Err(bad_request(format!("unknown pane id '{}'", pane.kind)));
    }

    // The preset shape carries the pane's own fields plus its resolved
    // collection membership, which is restored after the clone exists.
    let source = crate::preset::build_preset_pane(&ctx.db, &pane)
        .await
        .map_err(internal_error)?;
    let extra = source
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));

    let kind = source.kind.clone();
    let name = source.name.clone();
    let width = source.width;
    let icon = source.icon.clone();
    let description = source.description.clone();
    let cwd = source.cwd.clone();
    let height = source.height;
    let collection = source.collection.clone();

    let (snapshot, new_id) = apply_mutation(ctx, auth, pane.tab_id, Box::new(move |layout| {
        let (mut diff, temp_id) = tiling::new_pane(layout, &kind, &name, width, extra, None)?;
        // Append-only position, like every other pane created in a tab.
        let position = layout.panes.len().saturating_sub(1) as u32;
        for pane in [
            layout.pane_mut(temp_id),
            diff.panes_to_insert.iter_mut().find(|p| p.id == temp_id),
        ]
        .into_iter()
        .flatten()
        {
            pane.icon = icon.clone();
            pane.description = description.clone();
            pane.cwd = cwd.clone();
            pane.height = height;
            pane.collection = collection.clone();
            pane.position = position;
        }
        Ok((diff, Some(temp_id)))
    }), None)
    .await?;

    let new_id = new_id.ok_or_else(|| internal_error("clone did not create a pane"))?;
    if !source.collections.is_empty() {
        ctx.db
            .set_pane_collections(new_id, &source.collections)
            .await
            .map_err(internal_error)?;
    }
    Ok((new_id, snapshot))
}

// ─── Handlers ──────────────────────────────────────────────────────────────

/// Get a tab's current layout snapshot.
#[utoipa::path(get, path = "/api/layout/{tab_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn get_layout(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    require_tab_access(&auth, Permission::Read).await?;
    let tab = ctx
        .db
        .get_tab(tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    if !crate::layout::is_supported(&tab.layout_type) {
        return Err(bad_request(format!(
            "unsupported layout type '{}'",
            tab.layout_type
        )));
    }
    let layout = ctx.db.load_tab_layout(tab_id).await.map_err(internal_error)?;
    let snapshot = snapshot_from_layout(&ctx, &layout).await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

/// Create a new pane in a fresh column. With `after_pane_id` the column is
/// inserted to the right of that pane's column; otherwise it is appended at
/// the right of the tab.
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
    // Authorise before anything in the body is parsed. `extra` is client JSON,
    // and parsing it first meant an unauthorised caller could make the server
    // walk an arbitrarily deep document before being told no.
    require_tab_access(&auth, Permission::Write).await?;
    if !ctx.addon_manager.has_pane_id(&body.kind) {
        return Err(bad_request(format!("unknown pane id '{}'", body.kind)));
    }
    let extra = body
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
    let kind = body.kind.clone();
    let name = body.name.clone().unwrap_or_default();
    let width = body.width;
    let after_pane_id = body.after_pane_id;
    let snapshot = run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::new_pane(layout, &kind, &name, width, extra, after_pane_id)
            .map(|(d, id)| (d, Some(id)))
    }))
    .await?;
    Ok((StatusCode::CREATED, snapshot))
}

/// Split the given pane's column: append a new pane below its panes.
#[utoipa::path(post, path = "/api/layout/{tab_id}/pane/{pane_id}/split", tag = "layout",
    request_body = LayoutSplitPaneBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn split_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
    Json(body): Json<LayoutSplitPaneBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    // Same order as `create_pane`: decide first, parse second.
    require_tab_access(&auth, Permission::Write).await?;
    if !ctx.addon_manager.has_pane_id(&body.kind) {
        return Err(bad_request(format!("unknown pane id '{}'", body.kind)));
    }
    let extra = body
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
    let kind = body.kind.clone();
    let name = body.name.clone().unwrap_or_default();
    run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::split(layout, pane_id, &kind, &name, extra).map(|(d, id)| (d, Some(id)))
    }))
    .await
}

/// Run the pane-close engine end-to-end: notify the pane's addon, mutate the
/// layout, persist, refocus, fire addon events, and broadcast the new
/// snapshot. Shared by the HTTP handler and the addon `close_pane` RPC (e.g.
/// a terminal pane closing itself when its shell exits).
///
/// The caller is responsible for authorization — the HTTP handler checks
/// workspace write access first; the addon RPC path is trusted server-side
/// and additionally verifies addon ownership of the pane kind.
pub(crate) async fn close_pane_engine(
    ctx: &AppContext,
    pane_serve: &PaneServe,
    pane_id: i32,
    reason: &str,
) -> Result<LayoutSnapshot> {
    // A deleted pane must not keep a public listener or its addon subscription
    // alive. This is also safe when the row was already removed concurrently.
    pane_serve.close(pane_id).await;

    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    // Addon teardown runs before the tab is locked: an addon may call back
    // into the layout API while handling it, and the tab lock is not
    // reentrant.
    let _ = ctx.addon_manager.on_destroy(&pane.kind, pane_id, reason).await;

    let (snapshot, layout, diff, pane_map, tab_id) = {
        // The pane is read again under the lock: a concurrent move to another
        // tab would otherwise make this close run against the layout the pane
        // no longer lives in.
        let _guard = ctx.layout_locks.lock(pane.tab_id).await;
        let pane = ctx
            .db
            .get_pane(pane_id)
            .await?
            .ok_or_else(|| not_found("pane not found"))?;
        let tab = ctx
            .db
            .get_tab(pane.tab_id)
            .await?
            .ok_or_else(|| not_found("tab not found"))?;
        if !crate::layout::is_supported(&tab.layout_type) {
            return Err(bad_request(format!(
                "unsupported layout type '{}'",
                tab.layout_type
            )));
        }
        let was_focused = tab.focused_pane_id == Some(pane_id);

        let mut layout = ctx
            .db
            .load_tab_layout(pane.tab_id)
            .await
            .map_err(internal_error)?;
        // Where the closed pane sat — used to pick its nearest focus successor.
        let closed_col_pos = pane.column_id.and_then(|cid| layout.column_position(cid));
        let diff = tiling::close(&mut layout, pane_id).map_err(|e: LayoutError| bad_request(e.0))?;
        let pane_map = ctx
            .db
            .save_tab_layout(&mut layout, &diff)
            .await
            .map_err(internal_error)?;

        // If the focused pane was closed, move focus to the pane spatially
        // nearest to where it was (the one that slides into its slot, or the
        // closest neighbor across columns) — not the top-left of the tab.
        if was_focused {
            // Nearest to where the pane was; if it had no column (unplaced),
            // fall back to any remaining pane so focus never dangles.
            let next_id = closed_col_pos
                .and_then(|col_pos| tiling::nearest_pane(&layout, col_pos, pane.row_idx))
                .or_else(|| layout.panes.first().map(|p| p.id));
            if let Some(next_id) = next_id {
                if let Err(e) = ctx.db.set_focused_pane(pane.tab_id, Some(next_id)).await {
                    tracing::warn!("failed to refocus after close: {}", e);
                }
                ctx.broadcast_event(
                    "pane_focused",
                    &serde_json::json!({ "pane_id": next_id }),
                );
            }
        }

        let snapshot = snapshot_from_layout(ctx, &layout).await?;
        broadcast_layout(ctx, &snapshot);
        (snapshot, layout, diff, pane_map, pane.tab_id)
    };

    // The pane row is gone, so the delete trigger swept every notification
    // about it; clients still need the nudge to re-fetch their list.
    super::notification::broadcast_pane_notifications_gone(&ctx.event_tx, pane_id);

    emit_addon_events(ctx, &layout, &diff, &pane_map, tab_id).await;
    Ok(snapshot)
}

/// Close a pane, collapsing its column when empty.
#[utoipa::path(delete, path = "/api/layout/{tab_id}/pane/{pane_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn close_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(serve): Extension<Arc<PaneServe>>,
    Path((_tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    // Permission gate first — the shared engine does not re-check it (the
    // addon RPC path is trusted and skips this).
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    require_tab_access(&auth, Permission::Write).await?;

    let snapshot = close_pane_engine(&ctx, &serve, pane_id, "user").await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

/// Move a pane one step in a direction.
#[utoipa::path(post, path = "/api/layout/{tab_id}/pane/{pane_id}/move/{direction}", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn move_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, pane_id, direction)): Path<(i32, i32, String)>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    let dir = MoveDirection::parse(&direction)
        .ok_or_else(|| bad_request(format!("invalid direction '{}'", direction)))?;
    run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::move_pane(layout, pane_id, dir).map(|d| (d, None))
    }))
    .await
}

/// Move a pane to another tab in the same session. The pane leaves the source
/// tab's layout (column compacted/collapsed) and lands in the target tab's
/// rightmost column. Both tabs broadcast a new `layout_changed` snapshot.
#[utoipa::path(post, path = "/api/layout/pane/{pane_id}/move-to-tab/{tab_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn move_pane_to_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((pane_id, tab_id)): Path<(i32, i32)>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let source_tab_id = pane.tab_id;
    require_tab_access(&auth, Permission::Write).await?;

    // Both tabs change, so both are locked (in id order, see `lock_all`) for
    // the whole move: nothing else may read-modify-write either layout while
    // the pane is in flight.
    let _guards = ctx.layout_locks.lock_all(&[source_tab_id, tab_id]).await;
    let pane = ctx
        .db
        .get_pane(pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    let source_tab_id = pane.tab_id;

    // Capture the moved pane's position for the focus successor, mirroring
    // the close path.
    let source_layout = ctx
        .db
        .load_tab_layout(source_tab_id)
        .await
        .map_err(internal_error)?;
    let moved_col_pos = pane
        .column_id
        .and_then(|cid| source_layout.column_position(cid));
    let moved_row = pane.row_idx;
    let was_focused = ctx
        .db
        .get_tab(source_tab_id)
        .await?
        .map(|tab| tab.focused_pane_id == Some(pane_id))
        .unwrap_or(false);

    let (source_tab_id, target_tab_id) = ctx
        .db
        .move_pane_to_tab(pane_id, tab_id)
        .await
        .map_err(internal_error)?;

    // If the moved pane was focused, refocus the source tab's nearest
    // remaining pane — or follow the pane to the target tab when the source
    // is left empty.
    if was_focused {
        let source_layout = ctx
            .db
            .load_tab_layout(source_tab_id)
            .await
            .map_err(internal_error)?;
        let next_id = moved_col_pos
            .and_then(|col_pos| tiling::nearest_pane(&source_layout, col_pos, moved_row))
            .or_else(|| source_layout.panes.first().map(|p| p.id))
            .or(Some(pane_id));
        if let Some(next_id) = next_id {
            if let Err(e) = ctx.db.set_focused_pane(source_tab_id, Some(next_id)).await {
                tracing::warn!("failed to refocus after pane move: {}", e);
            }
            ctx.broadcast_event(
                "pane_focused",
                &serde_json::json!({ "pane_id": next_id }),
            );
        }
    }

    // Broadcast the authoritative layout for both affected tabs.
    for t in [source_tab_id, target_tab_id] {
        let layout = ctx
            .db
            .load_tab_layout(t)
            .await
            .map_err(internal_error)?;
        let snapshot = snapshot_from_layout(&ctx, &layout).await?;
        broadcast_layout(&ctx, &snapshot);
    }

    Ok(Json(ApiResponse {
        data: serde_json::json!({ "pane_id": pane_id, "source_tab_id": source_tab_id, "target_tab_id": target_tab_id }),
    }))
}

/// Resize a pane (height), shifting the delta onto its neighbor.
#[utoipa::path(put, path = "/api/layout/{tab_id}/pane/{pane_id}", tag = "layout",
    request_body = LayoutResizePaneBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn resize_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
    Json(body): Json<LayoutResizePaneBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::resize_pane(layout, pane_id, body.height).map(|d| (d, None))
    }))
    .await
}

/// Resize a column (width).
#[utoipa::path(put, path = "/api/layout/{tab_id}/column/{column_id}", tag = "layout",
    request_body = LayoutResizeColumnBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn resize_column(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, column_id)): Path<(i32, i32)>,
    auth: AuthUser,
    Json(body): Json<LayoutResizeColumnBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::resize_column(layout, column_id, body.width).map(|d| (d, None))
    }))
    .await
}

/// Change a pane's engine-owned state: minimize it, float it, dock it back,
/// or move/resize it while it floats. Every field is optional.
#[utoipa::path(put, path = "/api/layout/{tab_id}/pane/{pane_id}/state", tag = "layout",
    request_body = LayoutPaneStateBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn set_pane_state(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
    Json(body): Json<LayoutPaneStateBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    let minimized = body.minimized;
    let floating = body.floating;
    let rect = body.rect.map(|r| FloatRect {
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        z: 0,
    });
    // Minimizing takes the pane out of the layout, so focus moves the way it
    // does when a pane is closed: to the pane nearest to where it sat.
    let (snapshot, _) = apply_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::apply_pane_state(layout, pane_id, minimized, floating, rect).map(|d| (d, None))
    }), Some(pane_id))
    .await?;
    Ok(Json(ApiResponse { data: snapshot }))
}

/// Bring a floating pane to the front. A no-op for tiled panes.
#[utoipa::path(post, path = "/api/layout/{tab_id}/pane/{pane_id}/raise", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn raise_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((tab_id, pane_id)): Path<(i32, i32)>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::raise_pane(layout, pane_id).map(|d| (d, None))
    }))
    .await
}

/// Drag-and-drop a pane onto a row edge of a column.
#[utoipa::path(post, path = "/api/layout/{tab_id}/drop", tag = "layout",
    request_body = LayoutDropBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn drop_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutDropBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    let zone = DropZone::parse(&body.zone)
        .ok_or_else(|| bad_request(format!("invalid zone '{}'", body.zone)))?;
    let target = DropTarget {
        column_id: body.column_id,
        row_idx: body.row,
        zone,
    };
    let pane_id = body.pane_id;
    run_mutation(&ctx, &auth, tab_id, Box::new(move |layout| {
        tiling::drop_pane(layout, pane_id, &target).map(|d| (d, None))
    }))
    .await
}

/// Persist the tab's focused pane and notify clients: clear its "done" status
/// (focusing acknowledges completed work), drop its status notification, and
/// broadcast `pane_focused` so remote clients follow. Does not broadcast
/// `layout_changed`.
async fn persist_focus(
    ctx: &AppContext,
    tab_id: i32,
    pane_id: i32,
) -> Result<()> {
    ctx.db
        .set_focused_pane(tab_id, Some(pane_id))
        .await
        .map_err(internal_error)?;
    if ctx.db.clear_pane_done_status(pane_id).await? {
        ctx.broadcast_event(
            "pane_updated",
            &serde_json::json!({
                "pane_id": pane_id,
                "tab_id": tab_id,
            }),
        );
    }
    // The user is looking at the pane now, so its status notification has been
    // acknowledged and must not linger.
    super::notification::clear_status_notification_on_focus(&ctx.db, &ctx.event_tx, pane_id)
        .await?;
    ctx.broadcast_event(
        "pane_focused",
        &serde_json::json!({ "pane_id": pane_id }),
    );
    Ok(())
}

/// Focus a pane and notify remote clients so they follow.
#[utoipa::path(post, path = "/api/layout/{tab_id}/focus", tag = "layout",
    request_body = LayoutFocusBody,
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn focus_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(tab_id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<LayoutFocusBody>,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    require_tab_access(&auth, Permission::Write).await?;
    let _guard = ctx.layout_locks.lock(tab_id).await;
    let tab = ctx
        .db
        .get_tab(tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    if !crate::layout::is_supported(&tab.layout_type) {
        return Err(bad_request(format!(
            "unsupported layout type '{}'",
            tab.layout_type
        )));
    }
    let layout = ctx.db.load_tab_layout(tab_id).await.map_err(internal_error)?;
    if layout.pane(body.pane_id).is_none() {
        return Err(not_found("pane not found in tab"));
    }
    persist_focus(&ctx, tab_id, body.pane_id).await?;
    let snapshot = snapshot_from_layout(&ctx, &layout).await?;
    broadcast_layout(&ctx, &snapshot);
    Ok(Json(ApiResponse { data: snapshot }))
}
