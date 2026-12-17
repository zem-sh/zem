use axum::extract::{Extension, Path, Query};
use axum::http::StatusCode;
use axum::routing::{delete, get, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use tokio::sync::broadcast;
use utoipa::IntoParams;

use super::api_types::{
    validate_name, ApiResponse, ListResponse, PushNotificationBody, MAX_BODY_LEN,
};
use super::context::AppContext;
use super::helpers::{bad_request, build_event, Result};
use super::middleware::AuthUser;

use crate::db::{Database, Notification};
use crate::types::Event;

/// Tell clients the given notifications are gone so their lists and unread
/// counts drop them.
pub(crate) fn broadcast_notifications_removed(event_tx: &broadcast::Sender<Event>, ids: &[i32]) {
    for id in ids {
        let _ = event_tx.send(build_event(
            "notification_removed",
            &serde_json::json!({ "notification_id": id }),
        ));
    }
}

/// Tell clients the notifications tied to a pane are gone. A pane delete sweeps
/// them in a database trigger, so there are no ids to report — clients re-fetch
/// their list on `notification_removed`.
pub(crate) fn broadcast_pane_notifications_gone(event_tx: &broadcast::Sender<Event>, pane_id: i32) {
    let _ = event_tx.send(build_event(
        "notification_removed",
        &serde_json::json!({ "pane_id": pane_id }),
    ));
}

/// Focusing a pane acknowledges its status notification: the user is looking at
/// the pane now, so its status must not linger in the list. Plain notifications
/// for the pane stay — focus does not resolve them.
pub(crate) async fn clear_status_notification_on_focus(
    db: &Database,
    event_tx: &broadcast::Sender<Event>,
    pane_id: i32,
) -> anyhow::Result<()> {
    let removed = db.remove_status_notifications(pane_id).await?;
    broadcast_notifications_removed(event_tx, &removed);
    Ok(())
}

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

#[cfg(test)]
mod tests {
    use super::*;

    /// Focusing a pane drops its status notification and tells clients which id
    /// went; a plain notification about the same pane is left alone.
    #[tokio::test]
    async fn focusing_a_pane_clears_its_status_notification_only() {
        let path =
            std::env::temp_dir().join(format!("zem-test-focus-clear-{}.db", uuid::Uuid::new_v4()));
        let db = crate::db::open_database(&path)
            .await
            .expect("open test database");

        let session = db
            .upsert_session(&crate::Session::new("focus-clear".to_string()))
            .await
            .expect("upsert session");
        let tab = db
            .list_tabs(session.id)
            .await
            .expect("list tabs")
            .into_iter()
            .next()
            .expect("auto-created tab");
        let pane = db
            .upsert_pane(&crate::Pane::new(
                tab.id,
                "terminal".to_string(),
                "Terminal".to_string(),
            ))
            .await
            .expect("upsert pane");

        let (_, status) = db
            .replace_status_notification(pane.id, "Agent waiting for input", "", "warning", true)
            .await
            .expect("status notification");
        db.push_notification(
            "Build log",
            "",
            "info",
            "test",
            "global",
            None,
            None,
            true,
            Some(&serde_json::json!({ "type": "pane:open", "pane_id": pane.id }).to_string()),
        )
        .await
        .expect("plain pane notification");

        let (event_tx, mut event_rx) = broadcast::channel(16);
        clear_status_notification_on_focus(&db, &event_tx, pane.id)
            .await
            .expect("clear on focus");

        let remaining: Vec<String> = db
            .list_notifications(None, None, None, None)
            .await
            .expect("list notifications")
            .into_iter()
            .map(|n| n.title)
            .collect();
        assert_eq!(remaining, vec!["Build log".to_string()]);

        let event = event_rx.try_recv().expect("notification_removed event");
        assert_eq!(event.event_type, "notification_removed");
        let payload: serde_json::Value =
            serde_json::from_str(&event.payload).expect("parse payload");
        assert_eq!(payload["notification_id"].as_i64(), Some(status.id as i64));

        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }
}
