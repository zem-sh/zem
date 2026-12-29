use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::{IntoParams, ToSchema};

use super::api_types::{ApiResponse, CreateTabBody, ListResponse, UpdateTabBody};
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;
use super::pane_serve::PaneServe;

use crate::layout::HostPaneFlags;
use crate::types::Tab;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_tabs).post(create_tab))
        .route("/{id}", put(update_tab).delete(delete_tab))
        .route("/{id}/clone", post(clone_tab))
        .route("/{id}/focused-pane", put(set_focused_pane))
}

#[derive(Deserialize, IntoParams)]
pub struct TabQuery {
    pid: Option<i32>,
}

#[utoipa::path(get, path = "/api/tab", tag = "tabs",
    params(("pid" = Option<i32>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Tab>>))
)]
pub async fn list_tabs(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<TabQuery>,
) -> Result<Json<ApiResponse<ListResponse<Tab>>>> {
    let pid = params.pid.unwrap_or(0);
    let tabs = ctx.db.list_tabs(pid).await?;
    Ok(Json(ApiResponse {
        data: ListResponse { items: tabs },
    }))
}

#[utoipa::path(post, path = "/api/tab", tag = "tabs",
    request_body = CreateTabBody,
    responses((status = 201, body = ApiResponse<Tab>))
)]
pub async fn create_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateTabBody>,
) -> Result<(StatusCode, Json<ApiResponse<Tab>>)> {
    check_access(&auth, &Permission::Write)?;
    // New tabs start on the session's override, then the server's default
    // layout engine (built-in or an add-on layout), falling back to tiling
    // when that engine is unavailable.
    let session_default = ctx
        .db
        .get_session(body.session_id)
        .await?
        .and_then(|session| session.default_layout_type);
    let layout_type = crate::layout::host::default_layout_for_new_tab(
        &ctx.db,
        &ctx.addon_manager,
        session_default.as_deref(),
    )
    .await;
    let tab = ctx
        .db
        .create_tab_with_layout(
            body.session_id,
            &body.name,
            body.icon.as_deref(),
            &layout_type,
        )
        .await?;

    let event_payload =
        serde_json::json!({ "tab_id": tab.id, "session_id": tab.session_id, "name": tab.name });
    ctx.addon_manager
        .fire_app_event("tab_created", &event_payload)
        .await;
    ctx.broadcast_event("tab_created", &event_payload);

    // A new tab becomes the session's focused tab; if that session is focused,
    // its active directory changes with it (e.g. a tab with its own cwd).
    if ctx.get_focused_session_id().await == Some(tab.session_id) {
        ctx.activate_tab_cwd(tab.session_id).await;
    }

    tracing::info!(
        tab_id = tab.id,
        session_id = tab.session_id,
        name = %tab.name,
        user = %auth.username,
        "tab created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: tab })))
}

#[derive(Deserialize, ToSchema)]
pub struct SetFocusedPaneRequest {
    pub pane_id: i32,
}

/// Persist the pane a tab has focused. Focus lives on the tab so switching
/// tabs restores the pane the user left it on.
#[utoipa::path(put, path = "/api/tab/{id}/focused-pane", tag = "tabs",
    request_body = SetFocusedPaneRequest,
    responses((status = 200), (status = 400), (status = 404))
)]
pub async fn set_focused_pane(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<SetFocusedPaneRequest>,
) -> Result<StatusCode> {
    let tab = ctx
        .db
        .get_tab(id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    check_access(&auth, &Permission::Write)?;
    let pane = ctx
        .db
        .get_pane(body.pane_id)
        .await?
        .ok_or_else(|| not_found("pane not found"))?;
    if pane.tab_id != id {
        return Err(bad_request("pane does not belong to tab"));
    }
    if HostPaneFlags::of(&pane).minimized {
        return Err(bad_request("cannot focus a minimized pane"));
    }
    let _guard = ctx.layout_locks.lock(id).await;
    let _ = ctx.db.set_focused_pane(id, Some(body.pane_id)).await?;
    super::notification::clear_status_notification_on_focus(&ctx.db, &ctx.event_tx, body.pane_id)
        .await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(put, path = "/api/tab/{id}", tag = "tabs",
    request_body = UpdateTabBody,
    responses((status = 200, body = ApiResponse<Tab>), (status = 404))
)]
pub async fn update_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<UpdateTabBody>,
) -> Result<Json<ApiResponse<Tab>>> {
    let original = ctx
        .db
        .get_tab(id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    check_access(&auth, &Permission::Write)?;

    let mut tab = original.clone();
    if let Some(name) = body.name {
        tab.name = name;
    }
    if let Some(icon) = body.icon {
        tab.icon = Some(icon);
    }
    if let Some(pos) = body.position {
        tab.position = pos;
    }
    if let Some(pinned) = body.pinned {
        tab.pinned = pinned;
    }

    let mut tab = ctx
        .db
        .update_tab(
            id,
            Some(&tab.name),
            tab.icon.as_deref(),
            Some(tab.position),
            Some(tab.pinned),
        )
        .await?;

    if let Some(layout_type) = body.layout_type {
        super::layout::switch_tab_engine(&ctx, id, &layout_type).await?;
        tab = ctx
            .db
            .get_tab(id)
            .await?
            .ok_or_else(|| not_found("tab not found"))?;
    }

    let event_payload = serde_json::json!({ "tab_id": tab.id, "name": tab.name });
    ctx.addon_manager
        .fire_app_event("tab_updated", &event_payload)
        .await;
    ctx.broadcast_event("tab_updated", &event_payload);

    Ok(Json(ApiResponse { data: tab }))
}

#[utoipa::path(delete, path = "/api/tab/{id}", tag = "tabs",
    responses((status = 204), (status = 404))
)]
pub async fn delete_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(serve): Extension<Arc<PaneServe>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    // Read the panes before the delete: the tab delete cascades to them, and
    // clients need to be told their notifications went with them.
    let pane_ids: Vec<i32> = ctx
        .db
        .list_panes_by_tab(id)
        .await?
        .into_iter()
        .map(|pane| pane.id)
        .collect();
    let tab_session_id = ctx.db.get_tab(id).await?.map(|tab| tab.session_id);
    for pane_id in &pane_ids {
        serve.close(*pane_id).await;
    }
    ctx.db.delete_tab(id).await?;

    for pane_id in pane_ids {
        super::notification::broadcast_pane_notifications_gone(&ctx.event_tx, pane_id);
    }

    let event_payload = serde_json::json!({ "tab_id": id });
    ctx.addon_manager
        .fire_app_event("tab_deleted", &event_payload)
        .await;
    ctx.broadcast_event("tab_deleted", &event_payload);

    // The deleted tab may have been the focused one; the session falls back to
    // another tab, so refresh the active directory for addons.
    if let Some(session_id) = tab_session_id {
        if ctx.get_focused_session_id().await == Some(session_id)
            && ctx.db.get_session(session_id).await.ok().flatten().is_some()
        {
            ctx.activate_tab_cwd(session_id).await;
        }
    }

    tracing::info!(
        tab_id = id,
        user = %auth.username,
        "tab deleted"
    );

    Ok(StatusCode::NO_CONTENT)
}

/// Clone a tab into the same session (duplicate its layout and panes).
#[utoipa::path(post, path = "/api/tab/{id}/clone", tag = "tabs",
    responses((status = 201, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn clone_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    let tab = ctx
        .db
        .get_tab(id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    check_access(&auth, &Permission::Write)?;

    let new_id = crate::commands::clone::clone_tab_by_id(&ctx.db, &ctx.addon_manager, id)
        .await
        .map_err(|e| super::helpers::internal_error(format!("Failed to clone tab: {}", e)))?;

    let new_tab = ctx
        .db
        .get_tab(new_id)
        .await?
        .ok_or_else(|| not_found("cloned tab not found"))?;

    let event_payload = serde_json::json!({
        "tab_id": new_tab.id, "session_id": new_tab.session_id, "name": new_tab.name,
    });
    ctx.addon_manager
        .fire_app_event("tab_created", &event_payload)
        .await;
    ctx.broadcast_event("tab_created", &event_payload);

    if ctx.get_focused_session_id().await == Some(new_tab.session_id) {
        ctx.activate_tab_cwd(new_tab.session_id).await;
    }

    tracing::info!(
        tab_id = new_tab.id,
        cloned_from = id,
        session_id = new_tab.session_id,
        name = %new_tab.name,
        user = %auth.username,
        "tab cloned"
    );

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({ "id": new_id }),
        }),
    ))
}
