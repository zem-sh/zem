pub mod commands;
pub mod json_protocol;
pub mod manifest;
pub mod streaming;

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use anyhow::{Result, anyhow};
use tokio::sync::{mpsc, Mutex};

use json_protocol::JsonAddonClient;
use manifest::AddonManifest;

use crate::PaneOutputEvent;

pub use commands::AddonMeta;

pub struct AddonEntry {
    pub manifest: AddonManifest,
    #[allow(dead_code)]
    child: Option<tokio::process::Child>,
    pub(crate) client: JsonAddonClient,
}

pub struct RuntimeAction {
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub action: Option<serde_json::Value>,
}

pub struct AddonManager {
    pub(crate) addons: HashMap<String, AddonEntry>,
    pub(crate) pane_map: HashMap<String, String>,
    pub(crate) active_sessions: Arc<Mutex<HashMap<String, HashSet<i32>>>>,
    pub(crate) stream_manager: Arc<PaneStreamManager>,
    pub(crate) runtime_actions: Arc<Mutex<HashMap<(String, String), RuntimeAction>>>,
}

pub struct PaneStreamManager {
    active_streams: Mutex<HashMap<i32, HashMap<u64, StreamEntry>>>,
    applied_size: Mutex<HashMap<i32, PaneSize>>,
    next_stream_id: AtomicU64,
}

/// A single attached client's stream and last-reported grid size.
pub(crate) struct StreamEntry {
    #[allow(dead_code)]
    pub tx: mpsc::Sender<PaneOutputEvent>,
    pub cols: u16,
    pub rows: u16,
    pub width_px: u16,
    pub height_px: u16,
}

/// The PTY grid size for a pane.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PaneSize {
    pub cols: u16,
    pub rows: u16,
    pub width_px: u16,
    pub height_px: u16,
}

impl PaneStreamManager {
    pub fn new() -> Self {
        Self {
            active_streams: Mutex::new(HashMap::new()),
            applied_size: Mutex::new(HashMap::new()),
            next_stream_id: AtomicU64::new(1),
        }
    }

    /// Register a new attached client for a pane. Never rejects — multiple
    /// clients may attach to the same pane simultaneously. Returns a unique
    /// stream id that must be used for later `unregister`/`record_resize`.
    pub async fn register(&self, pane_id: i32, tx: mpsc::Sender<PaneOutputEvent>) -> u64 {
        let stream_id = self.next_stream_id.fetch_add(1, Ordering::Relaxed);
        let mut streams = self.active_streams.lock().await;
        streams
            .entry(pane_id)
            .or_default()
            .insert(stream_id, StreamEntry { tx, cols: 0, rows: 0, width_px: 0, height_px: 0 });
        stream_id
    }

    /// Record a client's reported grid size and return the new minimum size
    /// across all attached clients if it differs from the last applied size.
    pub async fn record_resize(
        &self,
        pane_id: i32,
        stream_id: u64,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Option<PaneSize> {
        {
            let mut streams = self.active_streams.lock().await;
            if let Some(entry) = streams.get_mut(&pane_id).and_then(|m| m.get_mut(&stream_id)) {
                entry.cols = cols;
                entry.rows = rows;
                entry.width_px = width_px;
                entry.height_px = height_px;
            }
        }
        self.recompute_min(pane_id).await
    }

    /// Remove a single client from a pane, returning the new minimum size if
    /// it changed after the client left.
    pub async fn unregister(&self, pane_id: i32, stream_id: u64) -> Option<PaneSize> {
        {
            let mut streams = self.active_streams.lock().await;
            if let Some(clients) = streams.get_mut(&pane_id) {
                clients.remove(&stream_id);
                if clients.is_empty() {
                    streams.remove(&pane_id);
                }
            }
        }
        self.recompute_min(pane_id).await
    }

    /// Remove all clients for a pane (pane destroyed).
    pub async fn unregister_all(&self, pane_id: i32) {
        {
            let mut streams = self.active_streams.lock().await;
            streams.remove(&pane_id);
        }
        let mut applied = self.applied_size.lock().await;
        applied.remove(&pane_id);
    }

    /// Recompute the minimum grid size across all attached clients for a pane
    /// and, if it changed, persist it and return it so the caller can apply it.
    async fn recompute_min(&self, pane_id: i32) -> Option<PaneSize> {
        let clients: Vec<PaneSize> = {
            let streams = self.active_streams.lock().await;
            streams
                .get(&pane_id)
                .map(|m| {
                    m.values()
                        .filter(|e| e.cols > 0 && e.rows > 0)
                        .map(|e| PaneSize { cols: e.cols, rows: e.rows, width_px: e.width_px, height_px: e.height_px })
                        .collect()
                })
                .unwrap_or_default()
        };

        if clients.is_empty() {
            return None;
        }

        let min_cols = clients.iter().map(|s| s.cols).min().unwrap();
        let min_rows = clients.iter().map(|s| s.rows).min().unwrap();
        let width_px = clients.iter().find(|s| s.cols == min_cols).map(|s| s.width_px).unwrap_or(0);
        let height_px = clients.iter().find(|s| s.rows == min_rows).map(|s| s.height_px).unwrap_or(0);

        let size = PaneSize { cols: min_cols, rows: min_rows, width_px, height_px };

        let mut applied = self.applied_size.lock().await;
        if applied.get(&pane_id) == Some(&size) {
            return None;
        }
        applied.insert(pane_id, size);
        Some(size)
    }

    pub async fn has_stream(&self, pane_id: i32) -> bool {
        let streams = self.active_streams.lock().await;
        streams.get(&pane_id).map(|m| !m.is_empty()).unwrap_or(false)
    }

    pub async fn active_count(&self) -> usize {
        let streams = self.active_streams.lock().await;
        streams.values().filter(|m| !m.is_empty()).count()
    }

    pub async fn shutdown_all(&self) {
        let streams = {
            let mut s = self.active_streams.lock().await;
            std::mem::take(&mut *s)
        };
        let _ = {
            let mut s = self.applied_size.lock().await;
            s.clear();
        };
        for (pane_id, clients) in streams {
            tracing::info!("closing {} stream(s) for pane {} during shutdown", clients.len(), pane_id);
            drop(clients);
        }
    }
}

impl Default for PaneStreamManager {
    fn default() -> Self {
        Self::new()
    }
}

impl AddonManager {
    fn new(addons: HashMap<String, AddonEntry>, pane_map: HashMap<String, String>) -> Self {
        Self {
            addons,
            pane_map,
            active_sessions: Arc::new(Mutex::new(HashMap::new())),
            stream_manager: Arc::new(PaneStreamManager::new()),
            runtime_actions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn load_all(addons_dir: &Path, db_endpoint: &str) -> Result<Self> {
        if !addons_dir.exists() {
            tracing::info!(
                "Addon directory {} does not exist, skipping",
                addons_dir.display()
            );
            return Ok(Self::new(HashMap::new(), HashMap::new()));
        }

        let entries = match tokio::fs::read_dir(addons_dir).await {
            Ok(e) => e,
            Err(e) => {
                tracing::error!(
                    "Failed to read addon directory {}: {}",
                    addons_dir.display(),
                    e
                );
                return Ok(Self::new(HashMap::new(), HashMap::new()));
            }
        };

        let mut addons = HashMap::new();
        let mut pane_map = HashMap::new();

        let mut entries_stream = entries;
        while let Some(entry) = entries_stream.next_entry().await? {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            if let Some(entry) = load_single_addon(&path, db_endpoint, &mut pane_map).await? {
                addons.insert(entry.0, entry.1);
            }
        }

        Ok(Self::new(addons, pane_map))
    }

    pub fn empty() -> Self {
        Self::new(HashMap::new(), HashMap::new())
    }

    pub(crate) fn entry_for_pane(&self, pane: &str) -> Result<&AddonEntry> {
        let key = self.pane_map.get(pane)
            .ok_or_else(|| anyhow!("no addon registered for pane '{}'", pane))?;
        self.addons.get(key)
            .ok_or_else(|| anyhow!("addon not found for key '{}'", key))
    }

    pub(crate) fn entry_for_id(&self, id: &str) -> Result<&AddonEntry> {
        self.addons.values().find(|e| e.manifest.id == id || e.manifest.short_key() == id)
            .ok_or_else(|| anyhow!("no addon with id '{}'", id))
    }

    pub fn stream_manager(&self) -> &Arc<PaneStreamManager> {
        &self.stream_manager
    }

    pub fn is_core_addon(id: &str) -> bool {
        id.starts_with("com.zem.")
    }
}

pub struct CommandInfo {
    pub name: String,
    pub read_only: bool,
    pub description: String,
    pub pane: String,
    pub title: String,
    pub icon: String,
    pub options: Vec<CommandOption>,
}

pub struct CommandOption {
    pub name: String,
    pub label: String,
    pub r#type: String,
    pub default_value: String,
    pub choices: Vec<CommandOptionChoice>,
}

pub struct CommandOptionChoice {
    pub value: String,
    pub label: String,
}

pub struct EventInfo {
    pub event_type: String,
}

pub struct ActionInfo {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub action: String,
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub ui_action: Option<serde_json::Value>,
}

pub struct StatusElement {
    pub element_type: String,
    pub value: String,
    pub color: String,
}

pub struct StatusBadge {
    pub value: String,
    pub color: String,
}

pub struct AddonInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub commands: Vec<CommandInfo>,
    pub collections: Vec<(String, String)>,
    pub panes: Vec<String>,
    pub events: Vec<EventInfo>,
    pub actions: Vec<ActionInfo>,
    pub config: Vec<ConfigFieldInfo>,
}

pub struct ConfigFieldInfo {
    pub name: String,
    pub label: String,
    pub field_type: String,
    pub default_value: String,
    pub description: String,
    pub choices: Vec<ConfigFieldChoiceInfo>,
}

pub struct ConfigFieldChoiceInfo {
    pub value: String,
    pub label: String,
}

async fn load_single_addon(
    path: &Path,
    db_endpoint: &str,
    pane_map: &mut HashMap<String, String>,
) -> Result<Option<(String, AddonEntry)>> {
    let manifest = match AddonManifest::load(path) {
        Ok(m) => m,
        Err(e) => {
            tracing::warn!("Failed to load addon manifest in {}: {}", path.display(), e);
            return Ok(None);
        }
    };

    let short_key = manifest.short_key().to_string();
    let exec_path = manifest.executable_path(path);

    if !exec_path.exists() {
        tracing::warn!(
            "Addon executable not found: {} (id: {})",
            exec_path.display(),
            manifest.id
        );
        return Ok(None);
    }

    let addon_dir = std::env::temp_dir().join("zem-addons");
    let socket_path = addon_dir.join(format!("{}.sock", short_key));
    if let Err(e) = tokio::fs::remove_file(&socket_path).await {
        if e.kind() != std::io::ErrorKind::NotFound {
            tracing::warn!("Failed to remove stale socket {}: {}", socket_path.display(), e);
        }
    }

    if let Err(e) = tokio::fs::create_dir_all(&addon_dir).await {
        tracing::error!("Failed to create addon socket directory {}: {}", addon_dir.display(), e);
        return Ok(None);
    }

    let mut child = match tokio::process::Command::new(&exec_path)
        .env("ADDON_SOCKET", socket_path.to_str().unwrap_or_default())
        .env("ADDON_DB_ENDPOINT", db_endpoint)
        .env("ADDON_ID", manifest.short_key())
        .env("ADDON_LOG_LEVEL", "info")
        .kill_on_drop(true)
        .spawn()
    {
        Ok(c) => c,
        Err(e) => {
            tracing::error!(
                "Failed to spawn addon {} (id: {}): {}",
                manifest.name,
                manifest.id,
                e
            );
            return Ok(None);
        }
    };

    let connected = wait_for_socket(socket_path.to_str().unwrap_or_default(), 5000).await;
    if !connected {
        tracing::error!(
            "Addon {} (id: {}) did not create socket {} within 5s",
            manifest.name,
            manifest.id,
            socket_path.display()
        );
        let _ = child.kill().await;
        return Ok(None);
    }

    let client = JsonAddonClient::new(socket_path.to_str().unwrap_or_default().to_string());

    for pane_def in &manifest.pane {
        if let Some(existing) = pane_map.get(&pane_def.name) {
            tracing::error!(
                "Pane name '{}' in addon {} conflicts with existing addon {}",
                pane_def.name,
                manifest.id,
                existing
            );
            let _ = child.kill().await;
            return Ok(None);
        }
        pane_map.insert(pane_def.name.clone(), short_key.clone());
    }

    tracing::info!(
        "Loaded addon: {} (id: {}, version: {}, panes: [{}])",
        manifest.name,
        manifest.id,
        manifest.version,
        manifest.pane.iter().map(|p| p.name.as_str()).collect::<Vec<_>>().join(", ")
    );

    Ok(Some((
        short_key,
        AddonEntry {
            manifest,
            child: Some(child),
            client,
        },
    )))
}

async fn wait_for_socket(path: &str, timeout_ms: u64) -> bool {
    let start = tokio::time::Instant::now();
    let timeout = std::time::Duration::from_millis(timeout_ms);
    loop {
        if tokio::fs::metadata(path).await.is_ok() {
            return true;
        }
        if start.elapsed() >= timeout {
            return false;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}
