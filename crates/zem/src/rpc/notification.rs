use super::context::ServiceContext;
use super::helpers::internal_err;
use crate::zem::{
    PushNotificationRequest, PushNotificationResponse, ListNotificationsRequest,
    ListNotificationsResponse, ReadNotificationRequest, ReadNotificationResponse,
    MarkNotificationReadRequest, MarkNotificationReadResponse,
    RemoveNotificationRequest, RemoveNotificationResponse,
    Notification as ProtoNotification,
};
use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;

fn parse_timestamp(s: &str) -> i64 {
    chrono::DateTime::parse_from_rfc3339(s)
        .map(|dt| dt.timestamp())
        .unwrap_or(0)
}

pub(super) fn notif_to_proto(n: crate::db::Notification) -> ProtoNotification {
    ProtoNotification {
        id: n.id,
        title: n.title,
        body: n.body,
        level: n.level,
        source: n.source,
        scope_type: n.scope_type,
        scope_id: n.scope_id,
        read: n.read,
        created_at: parse_timestamp(&n.created_at),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}

pub(super) async fn push_notification(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, PushNotificationRequest>,
) -> connectrpc::ServiceResult<PushNotificationResponse> {
    let req = request.view();
    let db = ctx.db();
    let notif = db.push_notification(
        &req.title, &req.body, &req.level,
        &req.source, &req.scope_type, req.scope_id,
    ).await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "notification_id": notif.id,
        "title": notif.title,
    });
    ctx.addon_manager().fire_app_event("notification_pushed", &event_payload).await;
    ctx.broadcast_event("notification_pushed", &event_payload);

    Response::ok(PushNotificationResponse {
        notification: Some(notif_to_proto(notif)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn list_notifications(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ListNotificationsRequest>,
) -> connectrpc::ServiceResult<ListNotificationsResponse> {
    let req = request.view();
    let db = ctx.db();
    let notifs = db.list_notifications(
        req.scope_type.as_deref(),
        req.scope_id,
        req.unread_only,
    ).await.map_err(internal_err)?;
    let proto_notifs = notifs.into_iter().map(notif_to_proto).collect();
    Response::ok(ListNotificationsResponse {
        notifications: proto_notifs,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn read_notification(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, ReadNotificationRequest>,
) -> connectrpc::ServiceResult<ReadNotificationResponse> {
    let req = request.view();
    let db = ctx.db();
    let notif = db.get_notification(req.id).await.map_err(internal_err)?
        .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "notification not found".to_string()))?;
    Response::ok(ReadNotificationResponse {
        notification: Some(notif_to_proto(notif)).into(),
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn mark_notification_read(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, MarkNotificationReadRequest>,
) -> connectrpc::ServiceResult<MarkNotificationReadResponse> {
    let req = request.view();
    let db = ctx.db();
    db.mark_notification_read(req.id).await.map_err(internal_err)?;
    Response::ok(MarkNotificationReadResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}

pub(super) async fn remove_notification(
    ctx: &dyn ServiceContext,
    request: connectrpc::ServiceRequest<'_, RemoveNotificationRequest>,
) -> connectrpc::ServiceResult<RemoveNotificationResponse> {
    let req = request.view();
    let db = ctx.db();
    db.remove_notification(req.id).await.map_err(internal_err)?;

    let event_payload = serde_json::json!({
        "notification_id": req.id,
    });
    ctx.addon_manager().fire_app_event("notification_removed", &event_payload).await;
    ctx.broadcast_event("notification_removed", &event_payload);

    Response::ok(RemoveNotificationResponse {
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    })
}
