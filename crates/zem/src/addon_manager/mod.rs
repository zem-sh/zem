pub mod commands;
pub mod json_protocol;
pub mod manifest;
pub mod streaming;

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use anyhow::Result;
use tokio::sync::{mpsc, Mutex};

use json_protocol::JsonAddonClient;
use manifest::AddonManifest;

use crate::PaneOutputEvent;

#[derive(Clone)]
pub struct UnixTransport {
    path: String,
}

impl UnixTransport {
    pub fn new(path: String) -> Self {
        Self { path }
    }
}

impl connectrpc::client::ClientTransport for UnixTransport {
    type ResponseBody = hyper::body::Incoming;
    type Error = connectrpc::ConnectError;

    fn send(
        &self,
        request: http::Request<connectrpc::client::ClientBody>,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<http::Response<Self::ResponseBody>, Self::Error>> + Send>> {
        let path = self.path.clone();
        Box::pin(async move {
            let stream = tokio::net::UnixStream::connect(&path)
                .await
                .map_err(|e| connectrpc::ConnectError::new(connectrpc::error::ErrorCode::Internal, e.to_string()))?;
            let io = hyper_util::rt::TokioIo::new(stream);
            let executor = hyper_util::rt::TokioExecutor::new();
            let (mut sender, conn) = hyper::client::conn::http2::handshake(executor, io)
                .await
                .map_err(|e| connectrpc::ConnectError::new(connectrpc::error::ErrorCode::Internal, e.to_string()))?;
            tokio::spawn(async move {
                let _ = conn.await;
            });
            sender.send_request(request).await
                .map_err(|e| connectrpc::ConnectError::new(connectrpc::error::ErrorCode::Internal, e.to_string()))
        })
    }
}

pub struct AddonEntry {
    pub manifest: AddonManifest,
    #[allow(dead_code)]
    child: Option<tokio::process::Child>,
    pub(crate) client: JsonAddonClient,
}

pub struct RuntimeStatus {
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
}

pub struct AddonManager {
    pub(crate) addons: HashMap<String, AddonEntry>,
    pub(crate) pane_map: HashMap<String, String>,
    pub(crate) active_sessions: Arc<Mutex<HashMap<String, HashSet<i32>>>>,
    pub(crate) stream_manager: Arc<PaneStreamManager>,
    pub(crate) runtime_statuses: Arc<Mutex<HashMap<(String, String), RuntimeStatus>>>,
}

pub struct PaneStreamManager {
    active_streams: Mutex<HashMap<i32, mpsc::Sender<PaneOutputEvent>>>,
}

impl PaneStreamManager {
    pub fn new() -> Self {
        Self {
            active_streams: Mutex::new(HashMap::new()),
        }
    }

    pub async fn register(&self, pane_id: i32, tx: mpsc::Sender<PaneOutputEvent>) -> bool {
        let mut streams = self.active_streams.lock().await;
        if streams.contains_key(&pane_id) {
            tracing::warn!("pane {} already has an active stream, rejecting duplicate", pane_id);
            return false;
        }
        streams.insert(pane_id, tx);
        true
    }

    pub async fn unregister(&self, pane_id: i32) {
        let mut streams = self.active_streams.lock().await;
        streams.remove(&pane_id);
    }

    pub async fn has_stream(&self, pane_id: i32) -> bool {
        let streams = self.active_streams.lock().await;
        streams.contains_key(&pane_id)
    }

    pub async fn active_count(&self) -> usize {
        let streams = self.active_streams.lock().await;
        streams.len()
    }

    pub async fn shutdown_all(&self) {
        let streams = {
            let mut s = self.active_streams.lock().await;
            std::mem::take(&mut *s)
        };
        for (pane_id, tx) in streams {
            tracing::info!("closing stream for pane {} during shutdown", pane_id);
            drop(tx);
        }
    }
}

impl Default for PaneStreamManager {
    fn default() -> Self {
        Self::new()
    }
}

impl AddonManager {
    pub async fn load_all(addons_dir: &Path, db_endpoint: &str) -> Result<Self> {
        let mut addons = HashMap::new();
        let mut pane_map = HashMap::new();

        if !addons_dir.exists() {
            tracing::info!(
                "Addon directory {} does not exist, skipping",
                addons_dir.display()
            );
            return Ok(Self {
                addons,
                pane_map,
                active_sessions: Arc::new(Mutex::new(HashMap::new())),
                stream_manager: Arc::new(PaneStreamManager::new()),
                runtime_statuses: Arc::new(Mutex::new(HashMap::new())),
            });
        }

        let entries = match tokio::fs::read_dir(addons_dir).await {
            Ok(e) => e,
            Err(e) => {
                tracing::error!(
                    "Failed to read addon directory {}: {}",
                    addons_dir.display(),
                    e
                );
                return Ok(Self {
                    addons,
                    pane_map,
                    active_sessions: Arc::new(Mutex::new(HashMap::new())),
                    stream_manager: Arc::new(PaneStreamManager::new()),
                    runtime_statuses: Arc::new(Mutex::new(HashMap::new())),
                });
            }
        };

        let mut entries_stream = entries;
        while let Some(entry) = entries_stream.next_entry().await? {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }

            let manifest = match AddonManifest::load(&path) {
                Ok(m) => m,
                Err(e) => {
                    tracing::warn!("Failed to load addon manifest in {}: {}", path.display(), e);
                    continue;
                }
            };

            let short_key = manifest.short_key().to_string();
            let exec_path = manifest.executable_path(&path);

            if !exec_path.exists() {
                tracing::warn!(
                    "Addon executable not found: {} (id: {})",
                    exec_path.display(),
                    manifest.id
                );
                continue;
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
                continue;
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
                    continue;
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
                continue;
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
                    continue;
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

            addons.insert(
                short_key.clone(),
                AddonEntry {
                    manifest,
                    child: Some(child),
                    client,
                },
            );
        }

        Ok(Self {
            addons,
            pane_map,
            active_sessions: Arc::new(Mutex::new(HashMap::new())),
            stream_manager: Arc::new(PaneStreamManager::new()),
            runtime_statuses: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub(crate) fn entry_for_pane(&self, pane: &str) -> Result<&AddonEntry> {
        let key = self.pane_map.get(pane)
            .ok_or_else(|| anyhow::anyhow!("no addon registered for pane '{}'", pane))?;
        self.addons.get(key)
            .ok_or_else(|| anyhow::anyhow!("addon not found for key '{}'", key))
    }

    pub(crate) fn entry_for_id(&self, id: &str) -> Result<&AddonEntry> {
        self.addons.values().find(|e| e.manifest.id == id || e.manifest.short_key() == id)
            .ok_or_else(|| anyhow::anyhow!("no addon with id '{}'", id))
    }

    pub(crate) fn entry_for_pane_name(&self, pane_name: &str) -> Result<&AddonEntry> {
        let key = self.pane_map.get(pane_name)
            .ok_or_else(|| anyhow::anyhow!("no addon registered for pane '{}'", pane_name))?;
        self.addons.get(key)
            .ok_or_else(|| anyhow::anyhow!("addon not found for key '{}'", key))
    }

    pub fn stream_manager(&self) -> &Arc<PaneStreamManager> {
        &self.stream_manager
    }
}

pub struct CommandInfo {
    pub name: String,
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

pub struct StatusInfo {
    pub id: String,
    pub action: String,
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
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
    pub statuses: Vec<StatusInfo>,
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
