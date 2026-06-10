use anyhow::Result;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct Notification {
    pub id: String,
    pub title: String,
    pub body: String,
    pub level: String,
    pub source: String,
    pub scope_type: String,
    pub scope_uuid: Option<String>,
    pub read: bool,
    pub created_at: i64,
}

pub struct NotificationManager {
    notifications: HashMap<String, Notification>,
    counter: AtomicU64,
}

impl NotificationManager {
    pub fn new() -> Self {
        Self {
            notifications: HashMap::new(),
            counter: AtomicU64::new(0),
        }
    }

    pub fn push(
        &mut self,
        title: &str,
        body: &str,
        level: &str,
        source: &str,
        scope_type: &str,
        scope_uuid: Option<&str>,
    ) -> Notification {
        let id = Uuid::new_v4().to_string();
        let created_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;

        let notification = Notification {
            id: id.clone(),
            title: title.to_string(),
            body: body.to_string(),
            level: level.to_string(),
            source: source.to_string(),
            scope_type: scope_type.to_string(),
            scope_uuid: scope_uuid.map(|s| s.to_string()),
            read: false,
            created_at,
        };

        self.notifications.insert(id.clone(), notification.clone());
        self.counter.fetch_add(1, Ordering::Relaxed);

        notification
    }

    pub fn list(
        &self,
        scope_type: Option<&str>,
        scope_uuid: Option<&str>,
        unread_only: Option<bool>,
    ) -> Vec<&Notification> {
        self.notifications
            .values()
            .filter(|n| {
                if let Some(st) = scope_type {
                    if n.scope_type != st {
                        return false;
                    }
                }
                if let Some(su) = scope_uuid {
                    if n.scope_uuid.as_deref() != Some(su) {
                        return false;
                    }
                }
                if unread_only.unwrap_or(false) && n.read {
                    return false;
                }
                true
            })
            .collect()
    }

    pub fn get(&self, id: &str) -> Option<&Notification> {
        self.notifications.get(id)
    }

    pub fn mark_read(&mut self, id: &str) -> Result<()> {
        if let Some(n) = self.notifications.get_mut(id) {
            n.read = true;
            Ok(())
        } else {
            anyhow::bail!("notification not found: {}", id)
        }
    }

    pub fn remove(&mut self, id: &str) -> Result<Notification> {
        self.notifications
            .remove(id)
            .ok_or_else(|| anyhow::anyhow!("notification not found: {}", id))
    }
}
