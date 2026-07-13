use std::sync::Arc;
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::{Json, Router};
use axum::routing::{delete, get, post, put};

use super::api_types::*;
use super::context::AppContext;
use super::helpers::{not_found, Result};

use crate::types::{Session, SessionUser};

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_sessions).post(create_session))
        .route("/{id}", get(get_session).delete(delete_session))
        .route("/{id}/rename", put(rename_session))
        .route("/{id}/focus", put(set_session_focus))
        .route("/{id}/lock", post(lock_session))
        .route("/{id}/unlock", post(unlock_session))
        .route("/{id}/users", get(list_session_users).post(add_session_user))
        .route("/{id}/users/{user_id}", delete(remove_session_user))
}

#[utoipa::path(get, path = "/api/sessions", tag = "sessions",
    responses((status = 200, body = ApiResponse<ListResponse<Session>>))
)]
async fn list_sessions(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Result<Json<ApiResponse<ListResponse<Session>>>> {
    let sessions = ctx.db.list_sessions().await?;
    Ok(Json(ApiResponse { data: ListResponse { items: sessions } }))
}

#[utoipa::path(post, path = "/api/sessions", tag = "sessions",
    request_body = CreateSessionBody,
    responses((status = 201, body = ApiResponse<Session>))
)]
async fn create_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<CreateSessionBody>,
) -> Result<(StatusCode, Json<ApiResponse<Session>>)> {
    // Get the default user UUID
    let users = ctx.db.list_users().await.unwrap_or_default();
    let owner_id = users.first().map(|u| u.uuid.as_str()).unwrap_or("");

    let session = ctx.db.create_session(&body.name, owner_id).await?;

    // Create a default workspace for the new session
    let ws = crate::types::Workspace::new("Workspace".to_string(), session.id);
    ctx.db.upsert_workspace(&ws).await?;

    Ok((StatusCode::CREATED, Json(ApiResponse { data: session })))
}

#[utoipa::path(get, path = "/api/sessions/{id}", tag = "sessions",
    responses((status = 200, body = ApiResponse<Session>), (status = 404))
)]
async fn get_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<Json<ApiResponse<Session>>> {
    let session = ctx.db.get_session(id).await?
        .ok_or_else(|| not_found("session not found"))?;
    Ok(Json(ApiResponse { data: session }))
}

#[utoipa::path(delete, path = "/api/sessions/{id}", tag = "sessions",
    responses((status = 204), (status = 404))
)]
async fn delete_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.delete_session(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/sessions/{id}/rename", tag = "sessions",
    request_body = RenameSessionBody,
    responses((status = 200), (status = 404))
)]
async fn rename_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    Json(body): Json<RenameSessionBody>,
) -> Result<StatusCode> {
    ctx.db.rename_session(id, &body.name).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(put, path = "/api/sessions/{id}/focus", tag = "sessions",
    request_body = SetSessionFocusBody,
    responses((status = 200), (status = 404))
)]
async fn set_session_focus(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    Json(body): Json<SetSessionFocusBody>,
) -> Result<StatusCode> {
    ctx.db.set_focused_workspace(id, body.focused_workspace_id).await?;
    ctx.db.set_focused_tab(id, body.focused_tab_id).await?;
    ctx.db.set_focused_pane(id, body.focused_pane_id).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(post, path = "/api/sessions/{id}/lock", tag = "sessions",
    responses((status = 200), (status = 404))
)]
async fn lock_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.lock_session(id).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(post, path = "/api/sessions/{id}/unlock", tag = "sessions",
    responses((status = 200), (status = 404))
)]
async fn unlock_session(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.unlock_session(id).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(get, path = "/api/sessions/{id}/users", tag = "sessions",
    responses((status = 200, body = ApiResponse<ListResponse<SessionUser>>))
)]
async fn list_session_users(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<Json<ApiResponse<ListResponse<SessionUser>>>> {
    let users = ctx.db.list_session_users(id).await?;
    Ok(Json(ApiResponse { data: ListResponse { items: users } }))
}

#[utoipa::path(post, path = "/api/sessions/{id}/users", tag = "sessions",
    request_body = AddSessionUserBody,
    responses((status = 201), (status = 404))
)]
async fn add_session_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    Json(body): Json<AddSessionUserBody>,
) -> Result<StatusCode> {
    ctx.db.add_session_user(id, &body.user_id, &body.role).await?;
    Ok(StatusCode::CREATED)
}

#[utoipa::path(delete, path = "/api/sessions/{id}/users/{user_id}", tag = "sessions",
    responses((status = 204), (status = 404))
)]
async fn remove_session_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((id, user_id)): Path<(i32, String)>,
) -> Result<StatusCode> {
    ctx.db.remove_session_user(id, &user_id).await?;
    Ok(StatusCode::NO_CONTENT)
}
