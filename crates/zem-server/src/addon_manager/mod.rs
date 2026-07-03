pub mod commands;
pub mod manifest;
pub mod streaming;

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use anyhow::Result;
use tokio::sync::Mutex;

use zem_common::proto_addon_lifecycle::{
    addon_lifecycle_client::AddonLifecycleClient, addon_stream_client::AddonStreamClient,
};

use manifest::AddonManifest;

pub struct AddonEntry {
    pub manifest: AddonManifest,
    child: Option<tokio::process::Child>,
    pub(crate) client: AddonLifecycleClient<tonic::transport::Channel>,
    pub(crate) stream_client: Option<AddonStreamClient<tonic::transport::Channel>>,
}

pub struct AddonManager {
    pub(crate) addons: HashMap<String, AddonEntry>,
    pub(crate) pane_map: HashMap<String, String>,
    pub(crate) active_sessions: Arc<Mutex<HashMap<String, HashSet<i32>>>>,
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
            });
        }

        let entries = match std::fs::read_dir(addons_dir) {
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
                });
            }
        };

        for entry in entries.flatten() {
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
            if let Err(e) = std::fs::remove_file(&socket_path) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    tracing::warn!("Failed to remove stale socket {}: {}", socket_path.display(), e);
                }
            }

            if let Err(e) = std::fs::create_dir_all(&addon_dir) {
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

            let lifecycle_client = match connect_unix(socket_path.to_str().unwrap_or_default()).await {
                Ok(c) => AddonLifecycleClient::new(c),
                Err(e) => {
                    tracing::error!(
                        "Failed to connect to addon {} (id: {}): {}",
                        manifest.name,
                        manifest.id,
                        e
                    );
                    let _ = child.kill().await;
                    continue;
                }
            };

            let stream_client = match connect_unix(socket_path.to_str().unwrap_or_default()).await {
                Ok(c) => Some(AddonStreamClient::new(c)),
                Err(_) => None,
            };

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
                    client: lifecycle_client,
                    stream_client,
                },
            );
        }

        Ok(Self {
            addons,
            pane_map,
            active_sessions: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub async fn shutdown(&mut self) {
        for (kind, mut entry) in self.addons.drain() {
            tracing::info!("Shutting down addon: {}", kind);
            if let Some(mut child) = entry.child.take() {
                let _ = child.kill().await;
            }
        }
        let addon_dir = std::env::temp_dir().join("zem-addons");
        if let Err(e) = std::fs::remove_dir_all(&addon_dir) {
            tracing::warn!("Failed to remove addon socket directory: {}", e);
        }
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
}

pub struct CommandInfo {
    pub name: String,
    pub description: String,
    pub pane: String,
}

pub struct EventInfo {
    pub event_type: String,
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

async fn connect_unix(path: &str) -> Result<tonic::transport::Channel, tonic::transport::Error> {
    use tokio::net::UnixStream;
    use tonic::transport::Endpoint;

    let path = path.to_owned();
    let channel = Endpoint::try_from("http://localhost")
        .expect("valid endpoint")
        .connect_with_connector(tower::service_fn(move |_: tonic::transport::Uri| {
            let path = path.clone();
            async move {
                let stream = UnixStream::connect(path).await?;
                Ok::<_, std::io::Error>(hyper_util::rt::TokioIo::new(stream))
            }
        }))
        .await?;
    Ok(channel)
}
