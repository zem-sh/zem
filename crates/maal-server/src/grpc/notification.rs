use crate::db::Notification;
use maal_common::proto::Notification as ProtoNotification;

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
