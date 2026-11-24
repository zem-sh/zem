use std::sync::Arc;

use axum::extract::{Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde::Deserialize;
use utoipa::{IntoParams, ToSchema};

use super::api_types::{validate_name, ApiResponse, CreateSessionBody, ListResponse, UpdateSessionBody};
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;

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
    validate_name(&body.name).map_err(bad_request)?;
    if let Some(ref base_dir) = body.base_directory {
        crate::util::path::validate_session_base(base_dir, None)
            .map_err(|e| bad_request(e.to_string()))?;
    }
    let mut session = Session::new(body.name.clone());
    session.cwd = body.cwd;
    session.base_directory = body.base_directory;
    session.icon = body.icon;
    session.color = body.color.filter(|c| !c.trim().is_empty());
    let mut session = ctx.db.upsert_session(&session).await?;
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut session).await;

    let event_payload =
        serde_json::json!({ "session_id": session.id, "name": session.name });
    ctx.addon_manager
        .fire_app_event("session_created", &event_payload)
        .await;
    ctx.broadcast_event("session_created", &event_payload);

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

    let mut session = ctx.db.upsert_session(&session).await?;
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut session).await;

    let event_payload =
        serde_json::json!({ "session_id": session.id, "name": session.name });
    ctx.addon_manager
        .fire_app_event("session_updated", &event_payload)
        .await;
    ctx.broadcast_event("session_updated", &event_payload);

    tracing::info!(
        session_id = session.id,
        name = %session.name,
        user = %auth.username,
        "session updated"
    );

    // If the effective working directory changed, fire a dedicated
    // `session_cwd_changed` event (distinct from the generic `session_updated`)
    // so addons like the current_dir / git status items can react live, and
    // retarget the file watcher. Only the focused session drives these, since
    // that's the directory addons display and watch.
    let new_cwd = super::helpers::resolve_session_cwd(&ctx.db, id).await;
    if old_cwd != new_cwd {
        let focused = ctx.get_focused_session_id().await;
        let is_focused = focused == Some(session.id);
        let cwd = new_cwd.unwrap_or_default();
        let cwd_payload = serde_json::json!({
            "session_id": session.id,
            "cwd": cwd,
        });
        // Broadcast to frontend clients too so open session settings dialogs
        // (and any other UI showing the session's directory) update live.
        ctx.broadcast_event("session_cwd_changed", &cwd_payload);
        if is_focused {
            ctx.addon_manager
                .fire_app_event("session_cwd_changed", &cwd_payload)
                .await;
            if ctx.presence.has_any_connections().await && !cwd.is_empty() {
                ctx.file_watcher.update_cwd(&cwd).await;
            }
        }
    }

    Ok(Json(ApiResponse { data: session }))
}

#[utoipa::path(delete, path = "/api/session/{id}", tag = "sessions",
    responses((status = 204), (status = 404))
)]
pub async fn delete_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    ctx.db.delete_session(id).await?;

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
    let _ = session;
    let tab = ctx
        .db
        .get_tab(body.tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    if tab.session_id != id {
        return Err(bad_request("tab does not belong to session"));
    }
    ctx.db.set_focused_tab(id, Some(body.tab_id)).await?;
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
    ctx.db
        .set_setting("focused_session_id", &id.to_string())
        .await?;
    Ok(StatusCode::OK)
}
