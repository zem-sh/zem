use std::sync::Arc;

use axum::extract::{Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde::Deserialize;
use utoipa::{IntoParams, ToSchema};

use super::api_types::{
    validate_name, ApiResponse, CreateSessionBody, ListResponse, UpdateSessionBody,
};
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;
use super::pane_serve::PaneServe;

use crate::types::Session;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_sessions).post(create_session))
        .route(
            "/{id}",
            get(get_session).put(update_session).delete(delete_session),
        )
        .route("/{id}/clone", post(clone_session))
        .route("/{id}/focused-tab", put(set_focused_tab))
        .route("/focus", get(get_focus))
        .route("/{id}/focus", put(focus_session))
}

#[derive(Deserialize, IntoParams)]
pub struct ListParams {
    pub pinned: Option<bool>,
}

#[utoipa::path(get, path = "/api/session", tag = "sessions",
    params(("pinned" = Option<bool>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Session>>))
)]
pub async fn list_sessions(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<ListParams>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<Session>>>> {
    let _ = &auth;
    let mut sessions = ctx.db.list_sessions().await?;
    if let Some(pinned) = params.pinned {
        sessions.retain(|p| p.pinned == pinned);
    }
    super::helpers::attach_resolved_cwd(&ctx.db, &mut sessions).await;
    Ok(Json(ApiResponse {
        data: ListResponse { items: sessions },
    }))
}

#[utoipa::path(post, path = "/api/session", tag = "sessions",
    request_body = CreateSessionBody,
    responses((status = 201, body = ApiResponse<Session>))
)]
pub async fn create_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateSessionBody>,
) -> Result<(StatusCode, Json<ApiResponse<Session>>)> {
    check_access(&auth, &Permission::Write)?;
    let session = crate::workspace::create_session_for_context(
        &ctx,
        crate::workspace::NewSession {
            name: body.name,
            cwd: body.cwd,
            base_directory: body.base_directory,
            icon: body.icon,
            color: body.color,
        },
    )
    .await
    .map_err(|error| match error {
        crate::workspace::CreateSessionError::Invalid(message) => bad_request(message),
        crate::workspace::CreateSessionError::Internal(error) => error.into(),
    })?;

    tracing::info!(
        session_id = session.id,
        name = %session.name,
        user = %auth.username,
        "session created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: session })))
}

#[utoipa::path(get, path = "/api/session/{id}", tag = "sessions",
    responses((status = 200, body = ApiResponse<Session>), (status = 404))
)]
pub async fn get_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<Session>>> {
    let _ = &auth;
    let mut session = ctx
        .db
        .get_session(id)
        .await?
        .ok_or_else(|| not_found("session not found"))?;
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut session).await;
    Ok(Json(ApiResponse { data: session }))
}

#[utoipa::path(put, path = "/api/session/{id}", tag = "sessions",
    request_body = UpdateSessionBody,
    responses((status = 200, body = ApiResponse<Session>), (status = 404))
)]
pub async fn update_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<UpdateSessionBody>,
) -> Result<Json<ApiResponse<Session>>> {
    check_access(&auth, &Permission::Write)?;
    if let Some(ref name) = body.name {
        validate_name(name).map_err(bad_request)?;
    }
    let original = ctx
        .db
        .get_session(id)
        .await?
        .ok_or_else(|| not_found("session not found"))?;

    let old_cwd = super::helpers::resolve_session_cwd(&ctx.db, id).await;

    let mut session = original.clone();
    if let Some(name) = body.name {
        session.name = name;
    }
    if let Some(cwd) = body.cwd {
        session.cwd = Some(cwd);
    }
    if let Some(base_dir) = body.base_directory {
        session.base_directory = Some(base_dir);
    }
    if let Some(icon) = body.icon {
        session.icon = Some(icon);
    }
    if let Some(color) = body.color {
        session.color = Some(color).filter(|c| !c.trim().is_empty());
    }
    if let Some(pinned) = body.pinned {
        session.pinned = pinned;
    }
    if let Some(active_env) = body.active_environment_id {
        session.active_environment_id = Some(active_env);
    }
    if let Some(layout_type) = body.default_layout_type {
        let layout_type = layout_type.trim();
        if layout_type.is_empty() {
            session.default_layout_type = None;
        } else {
            super::layout::require_engine(&ctx, layout_type).await?;
            session.default_layout_type = Some(layout_type.to_string());
        }
    }

    let environment_changed = original.active_environment_id != session.active_environment_id;

    let mut session = ctx.db.upsert_session(&session).await?;
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut session).await;

    let event_payload = serde_json::json!({ "session_id": session.id, "name": session.name });
    ctx.addon_manager
        .fire_app_event("session_updated", &event_payload)
        .await;
    ctx.broadcast_event("session_updated", &event_payload);

    // A session's variables are resolved from its active environment, so
    // switching it changes every value a client is showing. `session_updated`
    // carries no environment, so announce the switch on its own event.
    if environment_changed {
        let environment = ctx.db.resolve_environment_for_session(session.id).await?;
        let payload = serde_json::json!({
            "session_id": session.id,
            "environment_id": session.active_environment_id,
            "environment": environment,
        });
        ctx.addon_manager
            .fire_app_event("environment_changed", &payload)
            .await;
        ctx.broadcast_event("environment_changed", &payload);
    }

    tracing::info!(
        session_id = session.id,
        name = %session.name,
        user = %auth.username,
        "session updated"
    );

    // If the effective working directory changed, propagate it. The focused
    // session drives the addons (status items, version control) and the file
    // watcher, since that is the directory they display and watch; any other
    // session only needs clients showing its directory to update.
    let new_cwd = super::helpers::resolve_session_cwd(&ctx.db, id).await;
    if old_cwd != new_cwd {
        if ctx.get_focused_session_id().await == Some(session.id) {
            ctx.activate_session_cwd(session.id).await;
        } else {
            ctx.broadcast_event(
                "session_cwd_changed",
                &serde_json::json!({
                    "session_id": session.id,
                    "cwd": new_cwd.unwrap_or_default(),
                }),
            );
        }
    }

    Ok(Json(ApiResponse { data: session }))
}

#[utoipa::path(delete, path = "/api/session/{id}", tag = "sessions",
    responses((status = 204), (status = 404))
)]
pub async fn delete_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(serve): Extension<Arc<PaneServe>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    // Read the panes before the delete: the session delete cascades down to
    // them, and clients need to be told their notifications went with them.
    let pane_ids: Vec<i32> = ctx
        .db
        .list_panes(id)
        .await?
        .into_iter()
        .map(|pane| pane.id)
        .collect();
    for pane_id in &pane_ids {
        serve.close(*pane_id).await;
    }
    ctx.db.delete_session(id).await?;

    for pane_id in pane_ids {
        super::notification::broadcast_pane_notifications_gone(&ctx.event_tx, pane_id);
    }

    let event_payload = serde_json::json!({ "session_id": id });
    ctx.addon_manager
        .fire_app_event("session_deleted", &event_payload)
        .await;
    ctx.broadcast_event("session_deleted", &event_payload);

    tracing::info!(session_id = id, user = %auth.username, "session deleted");

    Ok(StatusCode::NO_CONTENT)
}

/// Clone a session (duplicate tabs, panes, environments, tasks).
#[utoipa::path(post, path = "/api/session/{id}/clone", tag = "sessions",
    responses((status = 201, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn clone_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    check_access(&auth, &Permission::Write)?;
    let session = ctx
        .db
        .get_session(id)
        .await?
        .ok_or_else(|| not_found("session not found"))?;

    let new_id = crate::commands::clone::clone_session_by_id(&ctx.db, &ctx.addon_manager, id)
        .await
        .map_err(|e| super::helpers::internal_error(format!("Failed to clone session: {}", e)))?;

    let new_session = ctx
        .db
        .get_session(new_id)
        .await?
        .ok_or_else(|| not_found("cloned session not found"))?;

    let event_payload = serde_json::json!({
        "session_id": new_session.id, "name": new_session.name,
    });
    ctx.addon_manager
        .fire_app_event("session_created", &event_payload)
        .await;
    ctx.broadcast_event("session_created", &event_payload);

    tracing::info!(
        session_id = new_session.id,
        cloned_from = id,
        name = %new_session.name,
        user = %auth.username,
        "session cloned"
    );

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({ "id": new_id }),
        }),
    ))
}

#[derive(Deserialize, ToSchema)]
pub struct SetFocusedTabRequest {
    pub tab_id: i32,
}

/// Persist the tab a session has focused. Focus lives on the session so
/// switching sessions restores the tab the user left it on.
#[utoipa::path(put, path = "/api/session/{id}/focused-tab", tag = "sessions",
    request_body = SetFocusedTabRequest,
    responses((status = 200), (status = 400), (status = 404))
)]
pub async fn set_focused_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<SetFocusedTabRequest>,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    let session = ctx
        .db
        .get_session(id)
        .await?
        .ok_or_else(|| not_found("session not found"))?;
    let tab = ctx
        .db
        .get_tab(body.tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    if tab.session_id != id {
        return Err(bad_request("tab does not belong to session"));
    }
    ctx.db.set_focused_tab(id, Some(body.tab_id)).await?;
    // Switching tabs can change the active directory (e.g. a worktree tab);
    // addon status items and the file watcher follow the focused tab.
    if session.focused_tab_id != Some(body.tab_id)
        && ctx.get_focused_session_id().await == Some(id)
    {
        ctx.activate_tab_cwd(id).await;
    }
    Ok(StatusCode::OK)
}

/// The session a client had focused when it last saved (restored on load).
#[utoipa::path(get, path = "/api/session/focus", tag = "sessions",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_focus(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let _ = &auth;
    let stored = ctx.db.get_setting("focused_session_id").await?;
    let focused_session_id = stored.and_then(|s| s.parse::<i32>().ok());
    Ok(Json(ApiResponse {
        data: serde_json::json!({ "focused_session_id": focused_session_id }),
    }))
}

/// Mark a session as the focused one (server-wide). Previously stored on the
/// workspace; with a single implicit workspace it lives in app settings.
///
/// Focusing a session is what makes its working directory the active one:
/// addons (status items, version control), the file watcher and every client
/// follow it. Re-focusing the already focused session is a no-op so clients
/// that mirror `session_focused` cannot bounce events back and forth.
#[utoipa::path(put, path = "/api/session/{id}/focus", tag = "sessions",
    responses((status = 200), (status = 404))
)]
pub async fn focus_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    ctx.db
        .get_session(id)
        .await?
        .ok_or_else(|| not_found("session not found"))?;
    if ctx.get_focused_session_id().await == Some(id) {
        return Ok(StatusCode::OK);
    }
    ctx.db
        .set_setting("focused_session_id", &id.to_string())
        .await?;
    ctx.broadcast_event("session_focused", &serde_json::json!({ "session_id": id }));
    ctx.activate_session_cwd(id).await;
    Ok(StatusCode::OK)
}
