use super::context::ServiceContext;
use super::helpers::internal_err;
use zem_common::proto::{
    ListNotificationsRequest, ListNotificationsResponse, MarkNotificationReadRequest,
    MarkNotificationReadResponse, Notification as ProtoNotification, PushNotificationRequest,
    PushNotificationResponse, ReadNotificationRequest, ReadNotificationResponse,
    RemoveNotificationRequest, RemoveNotificationResponse,
};
use serde_json::json;
use tonic::{Request, Response, Status};

use crate::db::Notification;

pub(super) fn notification_to_proto(n: Notification) -> ProtoNotification {
    let created_at = chrono::DateTime::parse_from_rfc3339(&n.created_at)
        .map(|dt| dt.timestamp())
        .unwrap_or(0);
    ProtoNotification {
        id: n.id,
        title: n.title,
        body: n.body,
        level: n.level,
        source: n.source,
        scope_type: n.scope_type,
        scope_id: n.scope_id,
        read: n.read,
        created_at,
    }
}

pub(super) async fn push_notification(
    ctx: &dyn ServiceContext,
    request: Request<PushNotificationRequest>,
) -> Result<Response<PushNotificationResponse>, Status> {
    let req = request.into_inner();
    let notification = {
        let db = ctx.db().lock().await;
        db.push_notification(
            &req.title,
            &req.body,
            &req.level,
            &req.source,
            &req.scope_type,
            req.scope_id,
        )
        .await
        .map_err(internal_err)?
    };

    ctx.addon_manager().fire_app_event("notification", &json!({
        "title": notification.title,
        "body": notification.body,
        "level": notification.level,
        "source": notification.source,
    })).await;

    Ok(Response::new(PushNotificationResponse {
        notification: Some(notification_to_proto(notification)),
    }))
}

pub(super) async fn list_notifications(
    ctx: &dyn ServiceContext,
    request: Request<ListNotificationsRequest>,
) -> Result<Response<ListNotificationsResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let notifications = db
        .list_notifications(req.scope_type.as_deref(), req.scope_id, req.unread_only)
        .await
        .map_err(internal_err)?;
    let items = notifications
        .into_iter()
        .map(notification_to_proto)
        .collect();
    Ok(Response::new(ListNotificationsResponse {
        notifications: items,
    }))
}

pub(super) async fn read_notification(
    ctx: &dyn ServiceContext,
    request: Request<ReadNotificationRequest>,
) -> Result<Response<ReadNotificationResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    let notification = db
        .get_notification(req.id)
        .await
        .map_err(internal_err)?
        .ok_or_else(|| Status::not_found("notification not found"))?;
    Ok(Response::new(ReadNotificationResponse {
        notification: Some(notification_to_proto(notification)),
    }))
}

pub(super) async fn mark_notification_read(
    ctx: &dyn ServiceContext,
    request: Request<MarkNotificationReadRequest>,
) -> Result<Response<MarkNotificationReadResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    db.mark_notification_read(req.id)
        .await
        .map_err(internal_err)?;
    Ok(Response::new(MarkNotificationReadResponse {}))
}

pub(super) async fn remove_notification(
    ctx: &dyn ServiceContext,
    request: Request<RemoveNotificationRequest>,
) -> Result<Response<RemoveNotificationResponse>, Status> {
    let req = request.into_inner();
    let db = ctx.db().lock().await;
    db.remove_notification(req.id).await.map_err(internal_err)?;
    Ok(Response::new(RemoveNotificationResponse {}))
}
