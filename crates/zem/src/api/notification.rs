use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{delete, get, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::IntoParams;

use super::api_types::{
    validate_name, ApiResponse, ListResponse, PushNotificationBody, MAX_BODY_LEN,
};
use super::context::AppContext;
use super::helpers::{bad_request, Result};
use super::middleware::AuthUser;

use crate::db::Notification;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_notifications).post(push_notification))
        .route("/read-all", put(mark_all_notifications_read))
        .route("/{id}/read", put(mark_notification_read))
        .route("/{id}", delete(remove_notification))
}

#[derive(Deserialize, IntoParams)]
pub struct ListNotifQuery {
    scope_type: Option<String>,
    scope_id: Option<i32>,
    for_user: Option<String>,
    unread_only: Option<bool>,
}

#[utoipa::path(get, path = "/api/notification", tag = "notifications",
    params(
        ("scope_type" = Option<String>, Query),
        ("scope_id" = Option<i32>, Query),
        ("for_user" = Option<String>, Query),
        ("unread_only" = Option<bool>, Query),
    ),
    responses((status = 200, body = ApiResponse<ListResponse<Notification>>))
)]
pub async fn list_notifications(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<ListNotifQuery>,
) -> Result<Json<ApiResponse<ListResponse<Notification>>>> {
    let notifs = ctx
        .db
        .list_notifications(
            params.scope_type.as_deref(),
            params.scope_id,
            params.for_user.as_deref(),
            params.unread_only,
        )
        .await?;
    Ok(Json(ApiResponse {
        data: ListResponse { items: notifs },
    }))
}

#[utoipa::path(post, path = "/api/notification", tag = "notifications",
    request_body = PushNotificationBody,
    responses((status = 201, body = ApiResponse<Notification>))
)]
pub async fn push_notification(
    Extension(ctx): Extension<Arc<AppContext>>,
    Json(body): Json<PushNotificationBody>,
) -> Result<(StatusCode, Json<ApiResponse<Notification>>)> {
    validate_name(&body.title).map_err(bad_request)?;
    if body.body.len() > MAX_BODY_LEN {
        return Err(bad_request(format!(
            "body exceeds maximum length of {}",
            MAX_BODY_LEN
        )));
    }
    let for_user_json = body
        .for_user
        .as_ref()
        .map(|users| serde_json::to_string(users).unwrap_or_default());
    let notif = ctx
        .db
        .push_notification(
            &body.title,
            &body.body,
            &body.level,
            &body.source,
            body.scope_type.as_deref().unwrap_or("global"),
            body.scope_id,
            for_user_json.as_deref(),
            body.silent.unwrap_or(false),
            body.action.as_deref(),
        )
        .await?;

    let event_payload = serde_json::json!({ "notification_id": notif.id });
    ctx.broadcast_event("notification_pushed", &event_payload);

    tracing::info!(
        notification_id = notif.id,
        title = %body.title,
        level = %body.level,
        source = %body.source,
        "notification pushed"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: notif })))
}

#[utoipa::path(put, path = "/api/notification/{id}/read", tag = "notifications",
    responses((status = 200), (status = 404))
)]
pub async fn mark_notification_read(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.mark_notification_read(id, &auth.uuid).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(put, path = "/api/notification/read-all", tag = "notifications",
    responses((status = 200))
)]
pub async fn mark_all_notifications_read(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<StatusCode> {
    ctx.db.mark_all_notifications_read(&auth.uuid).await?;
    Ok(StatusCode::OK)
}

#[utoipa::path(delete, path = "/api/notification/{id}", tag = "notifications",
    responses((status = 204), (status = 404))
)]
pub async fn remove_notification(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
) -> Result<StatusCode> {
    ctx.db.remove_notification(id).await?;

    let event_payload = serde_json::json!({ "notification_id": id });
    ctx.broadcast_event("notification_removed", &event_payload);

    Ok(StatusCode::NO_CONTENT)
}
