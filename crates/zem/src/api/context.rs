use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use serde::Serialize;
use tokio::sync::{broadcast, RwLock, Semaphore};
use tracing_subscriber::reload::Handle;

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::file_watcher::FileWatcher;
use crate::registry::Registry;
use crate::task_runner::TaskRunner;
use crate::types::Event;

use super::helpers::build_event;

// ─── Presence ──────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
pub struct PresenceUser {
    pub user_id: String,
    pub username: String,
    pub role: String,
    pub connected_at: i64,
}

#[derive(Debug, Clone)]
struct PresenceEntry {
    info: PresenceUser,
    connections: usize,
}

/// Tracks which users currently have an active `/ws/events` connection.
/// Connections are counted so multiple tabs/windows of the same user count as one.
#[derive(Clone, Default)]
pub struct PresenceRegistry {
    inner: Arc<RwLock<HashMap<String, PresenceEntry>>>,
}

impl PresenceRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Register a new connection. Returns the current online users.
    pub async fn register(
        &self,
        user_id: String,
        username: String,
        role: String,
    ) -> Vec<PresenceUser> {
        let mut inner = self.inner.write().await;
        let entry = inner.entry(user_id.clone()).or_insert_with(|| PresenceEntry {
            info: PresenceUser {
                user_id,
                username,
                role,
                connected_at: std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs() as i64,
            },
            connections: 0,
        });
        entry.connections += 1;
        inner.values().map(|e| e.info.clone()).collect()
    }

    /// Unregister a connection. Returns the current online users.
    pub async fn unregister(&self, user_id: &str) -> Vec<PresenceUser> {
        let mut inner = self.inner.write().await;
        if let Some(entry) = inner.get_mut(user_id) {
            entry.connections = entry.connections.saturating_sub(1);
            if entry.connections == 0 {
                inner.remove(user_id);
            }
        }
        inner.values().map(|e| e.info.clone()).collect()
    }

    pub async fn is_online(&self, user_id: &str) -> bool {
        let inner = self.inner.read().await;
        inner
            .get(user_id)
            .map(|e| e.connections > 0)
            .unwrap_or(false)
    }

    /// Whether any user is currently connected.
    pub async fn has_any_connections(&self) -> bool {
        !self.inner.read().await.is_empty()
    }
}

pub type ReloadHandle = Handle<tracing_subscriber::filter::EnvFilter, tracing_subscriber::Registry>;

#[derive(Clone, Serialize)]
pub struct LogField {
    pub name: String,
    pub value: String,
}

#[derive(Clone, Serialize)]
pub struct LogRecord {
    pub level: String,
    pub target: String,
    pub message: String,
    pub timestamp: i64,
    /// Where the log came from: `host` or an addon short key.
    pub source: String,
    /// Structured fields captured from the tracing event (message excluded).
    pub fields: Vec<LogField>,
}

pub const MAX_CONCURRENT_TASKS: usize = 8;
pub const MAX_LOG_BUFFER: usize = 500;

pub type LogBuffer = Arc<RwLock<VecDeque<LogRecord>>>;

#[derive(Clone)]
pub struct AppContext {
    pub db: Arc<Database>,
    pub addon_manager: Arc<AddonManager>,
    pub registry: Arc<Registry>,
    pub task_runner: Arc<TaskRunner>,
    pub event_tx: broadcast::Sender<Event>,
    pub log_tx: broadcast::Sender<LogRecord>,
    pub log_buffer: LogBuffer,
    pub log_level_handle: ReloadHandle,
    pub task_semaphore: Arc<Semaphore>,
    pub presence: PresenceRegistry,
    pub file_watcher: FileWatcher,
}

impl AppContext {
    pub fn broadcast_event(&self, event_type: &str, payload: &serde_json::Value) {
        let _ = self.event_tx.send(build_event(event_type, payload));
    }

    /// The focused session, stored in app settings (was workspace.focused_session_id).
    pub async fn get_focused_session_id(&self) -> Option<i32> {
        self.db
            .get_setting("focused_session_id")
            .await
            .ok()
            .flatten()
            .and_then(|v| v.parse().ok())
    }
}
