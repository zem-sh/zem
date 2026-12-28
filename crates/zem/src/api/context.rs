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

// ─── Layout write serialization ────────────────────────────────────────────

/// One mutex per tab, handed out on demand.
///
/// Every layout write is a read-modify-write of the whole tab (load → mutate →
/// save). Without a lock two clients can interleave and the second save
/// resurrects state the first one already replaced — `save_tab_layout` deletes
/// columns that cascade to their panes, so an interleaved insert can be lost
/// outright. Callers take the tab's lock before loading its layout.
#[derive(Clone, Default)]
pub struct LayoutLocks {
    inner: Arc<std::sync::Mutex<HashMap<i32, Arc<tokio::sync::Mutex<()>>>>>,
}

impl LayoutLocks {
    /// Lock a tab's layout for writing. The guard is owned, so it can outlive
    /// the map lookup.
    pub async fn lock(&self, tab_id: i32) -> tokio::sync::OwnedMutexGuard<()> {
        let mutex = {
            let mut map = self.inner.lock().expect("layout lock map poisoned");
            map.entry(tab_id)
                .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
                .clone()
        };
        mutex.lock_owned().await
    }

    /// Lock several tabs at once, always in ascending id order so two callers
    /// touching the same pair can never deadlock.
    pub async fn lock_all(&self, tab_ids: &[i32]) -> Vec<tokio::sync::OwnedMutexGuard<()>> {
        let mut ids = tab_ids.to_vec();
        ids.sort_unstable();
        ids.dedup();
        let mut guards = Vec::with_capacity(ids.len());
        for id in ids {
            guards.push(self.lock(id).await);
        }
        guards
    }
}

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
        let entry = inner
            .entry(user_id.clone())
            .or_insert_with(|| PresenceEntry {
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
    /// Serializes read-modify-write layout mutations per tab.
    pub layout_locks: LayoutLocks,
    pub file_watcher: FileWatcher,
    /// Which hosts and origins may call, and how callers are classified. Owned
    /// here because `tailscale serve` changes it while the server runs.
    pub access: crate::api::trust::AccessPolicy,
    /// Last known `tailscale` state, refreshed by `zem server remote status` and when
    /// remote access is toggled.
    pub tailscale: Arc<tokio::sync::RwLock<crate::remote::TailscaleStatus>>,
    /// Where the server keeps its files, reported by `GET /api/info`.
    pub data_dir: std::path::PathBuf,
}

impl AppContext {
    /// A snapshot of the Tailscale view of this machine.
    pub async fn tailnet_status(&self) -> crate::remote::TailscaleStatus {
        self.tailscale.read().await.clone()
    }

    /// Publish (or unpublish) on the tailnet and keep the access policy, the
    /// cached status and the API listeners consistent in one step.
    pub async fn set_tailnet_published(&self, dns_name: Option<String>) {
        self.access.set_tailnet(
            dns_name
                .clone()
                .map(|dns_name| crate::api::trust::TailnetPublish { dns_name }),
        );
        let mut status = self.tailscale.write().await;
        status.dns_name = dns_name.clone();
        status.serve_url = dns_name.map(|dns_name| format!("https://{dns_name}"));
    }

    pub fn data_dir(&self) -> &std::path::Path {
        &self.data_dir
    }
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

    /// Make the focused tab's effective directory the active one everywhere:
    /// fire `cwd_changed` for addons (status items, version control, notes)
    /// and retarget the file watcher at it. A tab with its own cwd (e.g. a
    /// worktree tab) wins over the session's resolved cwd.
    pub async fn activate_tab_cwd(&self, session_id: i32) {
        let cwd = super::helpers::resolve_focused_tab_cwd(&self.db, session_id)
            .await
            .unwrap_or_default();

        self.addon_manager
            .fire_app_event(
                "cwd_changed",
                &serde_json::json!({
                    "pane_id": 0,
                    "cwd": cwd,
                    "session_id": session_id,
                }),
            )
            .await;

        if !cwd.is_empty() && self.presence.has_any_connections().await {
            self.file_watcher.update_cwd(&cwd).await;
        }
    }

    /// Make a session's resolved working directory the active one everywhere:
    /// broadcast the session directory for clients, then activate the focused
    /// tab's effective directory for addons and the file watcher. Focus
    /// changes must go through here — without it addons keep operating on the
    /// previously focused directory.
    pub async fn activate_session_cwd(&self, session_id: i32) {
        let cwd = super::helpers::resolve_session_cwd(&self.db, session_id)
            .await
            .unwrap_or_default();

        self.broadcast_event(
            "session_cwd_changed",
            &serde_json::json!({ "session_id": session_id, "cwd": cwd }),
        );

        self.activate_tab_cwd(session_id).await;
    }
}
