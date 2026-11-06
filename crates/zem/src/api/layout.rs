use std::sync::Arc;

use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::Serialize;
use utoipa::ToSchema;

use super::api_types::{
    ApiResponse, LayoutCreatePaneBody, LayoutDropBody, LayoutFocusBody, LayoutResizeColumnBody,
    LayoutResizePaneBody, LayoutSplitPaneBody,
};
use super::collection::CollectionResolver;
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{bad_request, get_workspace_id_for_tab, internal_error, not_found, Result};
use super::middleware::AuthUser;

use crate::layout::tiling;
use crate::layout::{
    DropTarget, DropZone, LayoutDiff, LayoutError, LayoutResult, MoveDirection, TabLayout,
};
use crate::types::{Column, PaneMeta};

/// A tab's complete layout state as seen by clients. Mutations return this so
/// the caller can apply the new state without a refetch; it is also broadcast
/// to other clients via the `layout_changed` event.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct LayoutSnapshot {
    pub tab_id: i32,
    pub layout_type: String,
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
        .route("/{tab_id}/pane/{pane_id}/move/{direction}", post(move_pane))
        .route("/pane/{pane_id}/move-to-tab/{tab_id}", post(move_pane_to_tab))
        .route("/{tab_id}/column/{column_id}", put(resize_column))
        .route("/{tab_id}/drop", post(drop_pane))
        .route("/{tab_id}/focus", post(focus_pane))
}

/// An engine mutation: mutate the tab's layout and describe what changed.
type LayoutOp = Box<dyn FnOnce(&mut TabLayout) -> LayoutResult<(LayoutDiff, Option<i32>)> + Send>;

// ─── Shared helpers ────────────────────────────────────────────────────────

async fn require_workspace_access(
    ctx: &AppContext,
    auth: &AuthUser,
    tab_id: i32,
    permission: Permission,
) -> Result<Option<i32>> {
    let ws_id = get_workspace_id_for_tab(&ctx.db, tab_id).await;
    if let Some(ws) = ws_id {
        if ws > 0 {
            check_workspace_access(ctx, ws, auth, &permission).await?;
        }
    }
    Ok(ws_id)
}

async fn snapshot_from_layout(
    ctx: &AppContext,
    layout: &TabLayout,
    ws_id: Option<i32>,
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
            pane.collection.as_deref(),
            ws_id,
        );
    }

    // Only report a focused pane that actually lives in this tab — the
    // workspace focus may point at another tab's pane.
    let focused_pane_id = match ws_id {
        Some(id) => ctx
            .db
            .get_workspace(id)
            .await?
            .and_then(|w| w.focused_pane_id)
            .filter(|pid| layout.panes.iter().any(|p| p.id == *pid)),
        None => None,
    };

    Ok(LayoutSnapshot {
        tab_id: layout.tab_id,
        layout_type: tab.layout_type,
        columns,
        panes,
        focused_pane_id,
    })
}

fn broadcast_layout(ctx: &AppContext, snapshot: &LayoutSnapshot, ws_id: Option<i32>) {
    let payload = serde_json::json!({
        "tab_id": snapshot.tab_id,
        "workspace_id": ws_id,
        "layout_type": snapshot.layout_type,
        "columns": snapshot.columns,
        "panes": snapshot.panes,
        "focused_pane_id": snapshot.focused_pane_id,
    });
    ctx.broadcast_event("layout_changed", &payload, ws_id);
}

async fn emit_addon_events(
    ctx: &AppContext,
    layout: &TabLayout,
    diff: &LayoutDiff,
    pane_map: &std::collections::HashMap<i32, i32>,
    tab_id: i32,
    ws_id: Option<i32>,
) {
    for pane in &diff.panes_to_insert {
        let pid = pane_map.get(&pane.id).copied().unwrap_or(pane.id);
        ctx.addon_manager
            .fire_app_event(
                "pane_created",
                &serde_json::json!({
                    "pane_id": pid, "tab_id": tab_id, "kind": crate::types::pane_name(&pane.kind), "name": pane.name, "workspace_id": ws_id,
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
                        "pane_id": pane.id, "tab_id": tab_id, "kind": crate::types::pane_name(&pane.kind), "name": pane.name, "workspace_id": ws_id,
                    }),
                )
                .await;
        }
    }
    for pid in &diff.pane_ids_to_delete {
        ctx.addon_manager
            .fire_app_event(
                "pane_deleted",
                &serde_json::json!({ "pane_id": pid, "tab_id": tab_id, "workspace_id": ws_id }),
            )
            .await;
    }
}

/// Run an engine mutation end-to-end: load the tab's layout, apply the
/// operation, persist atomically, focus any newly created pane, notify
/// addons, broadcast the new layout, and return it.
async fn run_mutation(
    ctx: &AppContext,
    auth: &AuthUser,
    tab_id: i32,
    op: LayoutOp,
) -> Result<Json<ApiResponse<LayoutSnapshot>>> {
    let ws_id = require_workspace_access(ctx, auth, tab_id, Permission::Write).await?;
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
    let (diff, temp_pane_id) = op(&mut layout).map_err(|e: LayoutError| bad_request(e.0))?;

    // Mirror pane.rs creation behavior for brand-new panes: apply the addon's
    // default icon and resolve the project's working directory server-side.
    if let Some(temp_id) = temp_pane_id {
        if let Some(pane) = layout.pane_mut(temp_id) {
            pane.icon = ctx.addon_manager.default_pane_icon(&pane.kind);
            pane.cwd = super::helpers::resolve_project_cwd(&ctx.db, tab.project_id).await;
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
        if let Some(ws) = ws_id {
            if let Err(e) = ctx.db.set_focused_pane(ws, Some(pid)).await {
                tracing::warn!("failed to focus new pane {}: {}", pid, e);
            }
            ctx.broadcast_event(
                "pane_focused",
                &serde_json::json!({ "workspace_id": ws, "pane_id": pid }),
                Some(ws),
            );
        }
    }

    emit_addon_events(ctx, &layout, &diff, &pane_map, tab_id, ws_id).await;
    let snapshot = snapshot_from_layout(ctx, &layout, ws_id).await?;
    broadcast_layout(ctx, &snapshot, ws_id);
    Ok(Json(ApiResponse { data: snapshot }))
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
    let ws_id = require_workspace_access(&ctx, &auth, tab_id, Permission::Read).await?;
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
    let snapshot = snapshot_from_layout(&ctx, &layout, ws_id).await?;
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
    pane_id: i32,
    reason: &str,
) -> Result<LayoutSnapshot> {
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
    let ws_id = get_workspace_id_for_tab(&ctx.db, pane.tab_id).await;
    let was_focused = match ws_id {
        Some(ws) => ctx
            .db
            .get_workspace(ws)
            .await?
            .map(|w| w.focused_pane_id == Some(pane_id))
            .unwrap_or(false),
        None => false,
    };
    let _ = ctx.addon_manager.on_destroy(&pane.kind, pane_id, reason).await;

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
        if let Some(ws) = ws_id {
            // Nearest to where the pane was; if it had no column (unplaced),
            // fall back to any remaining pane so focus never dangles.
            let next_id = closed_col_pos
                .and_then(|col_pos| tiling::nearest_pane(&layout, col_pos, pane.row_idx))
                .or_else(|| layout.panes.first().map(|p| p.id));
            if let Some(next_id) = next_id {
                if let Err(e) = ctx.db.set_focused_pane(ws, Some(next_id)).await {
                    tracing::warn!("failed to refocus after close: {}", e);
                }
                ctx.broadcast_event(
                    "pane_focused",
                    &serde_json::json!({ "workspace_id": ws, "pane_id": next_id }),
                    Some(ws),
                );
            }
        }
    }

    emit_addon_events(ctx, &layout, &diff, &pane_map, pane.tab_id, ws_id).await;
    let snapshot = snapshot_from_layout(ctx, &layout, ws_id).await?;
    broadcast_layout(ctx, &snapshot, ws_id);
    Ok(snapshot)
}

/// Close a pane, collapsing its column when empty.
#[utoipa::path(delete, path = "/api/layout/{tab_id}/pane/{pane_id}", tag = "layout",
    responses((status = 200, body = ApiResponse<LayoutSnapshot>), (status = 404))
)]
pub async fn close_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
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
    let _ = require_workspace_access(&ctx, &auth, pane.tab_id, Permission::Write).await?;

    let snapshot = close_pane_engine(&ctx, pane_id, "user").await?;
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

/// Move a pane to another tab in the same project. The pane leaves the source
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
    let ws_id = require_workspace_access(&ctx, &auth, source_tab_id, Permission::Write).await?;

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
    let was_focused = match ws_id {
        Some(ws) => ctx
            .db
            .get_workspace(ws)
            .await?
            .map(|w| w.focused_pane_id == Some(pane_id))
            .unwrap_or(false),
        None => false,
    };

    let (source_tab_id, target_tab_id) = ctx
        .db
        .move_pane_to_tab(pane_id, tab_id)
        .await
        .map_err(internal_error)?;

    // If the moved pane was focused, refocus the source tab's nearest
    // remaining pane — or follow the pane to the target tab when the source
    // is left empty.
    if was_focused {
        if let Some(ws) = ws_id {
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
                if let Err(e) = ctx.db.set_focused_pane(ws, Some(next_id)).await {
                    tracing::warn!("failed to refocus after pane move: {}", e);
                }
                ctx.broadcast_event(
                    "pane_focused",
                    &serde_json::json!({ "workspace_id": ws, "pane_id": next_id }),
                    Some(ws),
                );
            }
        }
    }

    // Broadcast the authoritative layout for both affected tabs.
    for t in [source_tab_id, target_tab_id] {
        let layout = ctx
            .db
            .load_tab_layout(t)
            .await
            .map_err(internal_error)?;
        let snapshot = snapshot_from_layout(&ctx, &layout, ws_id).await?;
        broadcast_layout(&ctx, &snapshot, ws_id);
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

/// Persist workspace focus on a pane and notify clients: clear its "done"
/// status (focusing acknowledges completed work) and broadcast `pane_focused`
/// so remote clients follow. Does not broadcast `layout_changed`.
async fn persist_focus(ctx: &AppContext, ws_id: i32, pane_id: i32) -> Result<()> {
    ctx.db
        .set_focused_pane(ws_id, Some(pane_id))
        .await
        .map_err(internal_error)?;
    let pane_tab_id = ctx.db.get_pane(pane_id).await?.map(|p| p.tab_id);
    if ctx.db.clear_pane_done_status(pane_id).await? {
        ctx.broadcast_event(
            "pane_updated",
            &serde_json::json!({
                "pane_id": pane_id,
                "tab_id": pane_tab_id,
                "workspace_id": ws_id,
            }),
            Some(ws_id),
        );
    }
    ctx.broadcast_event(
        "pane_focused",
        &serde_json::json!({ "workspace_id": ws_id, "pane_id": pane_id }),
        Some(ws_id),
    );
    Ok(())
}

/// Focus a pane (also persists workspace focus so remote clients follow).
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
    let ws_id = require_workspace_access(&ctx, &auth, tab_id, Permission::Write).await?;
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
    if let Some(ws) = ws_id {
        persist_focus(&ctx, ws, body.pane_id).await?;
    }
    let snapshot = snapshot_from_layout(&ctx, &layout, ws_id).await?;
    broadcast_layout(&ctx, &snapshot, ws_id);
    Ok(Json(ApiResponse { data: snapshot }))
}
