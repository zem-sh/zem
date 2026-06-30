pub mod manifest;

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use anyhow::Result;
use tokio::sync::{broadcast, Mutex};

use maal_common::proto_addon_lifecycle::{
    addon_lifecycle_client::AddonLifecycleClient, addon_stream_client::AddonStreamClient,
    AppEventRequest, AttachEvent, CommandRequest, CommandResponse,
    CreateEvent, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};
use maal_common::PaneOutputEvent;

use manifest::AddonManifest;

pub struct AddonEntry {
    pub manifest: AddonManifest,
    child: Option<tokio::process::Child>,
    client: AddonLifecycleClient<tonic::transport::Channel>,
    stream_client: Option<AddonStreamClient<tonic::transport::Channel>>,
}

pub struct AddonManager {
    addons: HashMap<String, AddonEntry>,
    pane_map: HashMap<String, String>,
    active_sessions: Arc<Mutex<HashMap<String, HashSet<i32>>>>,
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

            // Clean up stale socket
            let addon_dir = std::env::temp_dir().join("maal-addons");
            let socket_path = addon_dir.join(format!("{}.sock", short_key));
            if let Err(e) = std::fs::remove_file(&socket_path) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    tracing::warn!("Failed to remove stale socket {}: {}", socket_path.display(), e);
                }
            }

            // Ensure socket directory exists
            if let Err(e) = std::fs::create_dir_all(&addon_dir) {
                tracing::error!("Failed to create addon socket directory {}: {}", addon_dir.display(), e);
                continue;
            }

            // Spawn the addon process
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

            // Wait for socket to appear (up to 5 seconds)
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

            // Connect to the addon's gRPC server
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

            // Try to connect a second client for streaming (separate channel)
            let stream_client = match connect_unix(socket_path.to_str().unwrap_or_default()).await {
                Ok(c) => Some(AddonStreamClient::new(c)),
                Err(_) => None,  // Non-streaming addon, this is fine
            };

            // Register pane names from manifest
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

    pub async fn on_create(
        &self,
        pane_id: i32,
        tab_id: i32,
        workspace_id: i32,
        cwd: Option<&str>,
        extra: &str,
        pane: &str,
    ) -> Result<(String, Option<String>)> {
        let entry = self.entry_for_pane(pane)?;

        let mut client = entry.client.clone();
        let resp = client
            .on_create(CreateEvent {
                pane_id,
                tab_id,
                workspace_id,
                cwd: cwd.unwrap_or("").to_string(),
                extra: extra.to_string(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_create failed: {}", e))?;

        {
            let mut sessions = self.active_sessions.lock().await;
            sessions.entry(pane.to_string()).or_default().insert(pane_id);
        }

        let inner = resp.into_inner();
        let collection = if inner.collection.is_empty() {
            None
        } else {
            Some(inner.collection)
        };
        Ok((inner.extra, collection))
    }

    pub async fn on_attach(
        &self,
        pane_id: i32,
        tab_id: i32,
        workspace_id: i32,
        extra: &str,
        pane: &str,
    ) -> Result<String> {
        let entry = self.entry_for_pane(pane)?;

        let mut client = entry.client.clone();
        let resp = client
            .on_attach(AttachEvent {
                pane_id,
                tab_id,
                workspace_id,
                extra: extra.to_string(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_attach failed: {}", e))?;

        Ok(resp.into_inner().extra)
    }

    pub async fn deactivate_session(&self, pane: &str, pane_id: i32) {
        let mut sessions = self.active_sessions.lock().await;
        if let Some(panes) = sessions.get_mut(pane) {
            panes.remove(&pane_id);
        }
    }

    pub async fn has_session(&self, pane: &str, pane_id: i32) -> bool {
        let sessions = self.active_sessions.lock().await;
        sessions.get(pane).map_or(false, |panes| panes.contains(&pane_id))
    }

    pub async fn on_destroy(&self, pane: &str, pane_id: i32, reason: &str) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        client
            .on_destroy(DestroyEvent {
                pane_id,
                reason: reason.to_string(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_destroy failed: {}", e))?;
        Ok(())
    }

    pub async fn on_resize(
        &self,
        pane: &str,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        client
            .on_resize(ResizeEvent {
                pane_id,
                cols: cols as u32,
                rows: rows as u32,
                width_px: width_px as u32,
                height_px: height_px as u32,
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_resize failed: {}", e))?;
        Ok(())
    }

    pub async fn on_focus(&self, pane: &str, pane_id: i32) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        client
            .on_focus(FocusEvent {
                pane_id,
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_focus failed: {}", e))?;
        Ok(())
    }

    pub async fn fire_app_event(&self, event_type: &str, payload: &serde_json::Value) {
        let payload_bytes = serde_json::to_vec(payload).unwrap_or_default();
        for entry in self.addons.values() {
            let mut client = entry.client.clone();
            let _ = client
                .on_app_event(AppEventRequest {
                    event_type: event_type.to_string(),
                    payload: payload_bytes.clone(),
                })
                .await;
        }
    }

    pub async fn execute_command(
        &self,
        pane: &str,
        pane_id: i32,
        command: &str,
        payload: &[u8],
    ) -> Result<tonic::Streaming<CommandResponse>> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        let stream = client
            .execute_command(CommandRequest {
                pane_id,
                command: command.to_string(),
                payload: payload.to_vec(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("execute_command failed: {}", e))?
            .into_inner();
        Ok(stream)
    }

    pub async fn execute_addon_command(
        &self,
        addon_id: &str,
        command: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
    ) -> Result<tonic::Streaming<CommandResponse>> {
        let entry = self.entry_for_id(addon_id)?;
        let mut client = entry.client.clone();
        let stream = client
            .execute_command(CommandRequest {
                pane_id: pane_id.unwrap_or(0),
                command: command.to_string(),
                payload: payload.to_vec(),
                pane: pane.unwrap_or("").to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("execute_addon_command failed: {}", e))?
            .into_inner();
        Ok(stream)
    }

    pub async fn init_stream(
        &self,
        pane: &str,
        pane_id: i32,
    ) -> Result<(
        broadcast::Sender<PaneOutputEvent>,
        tonic::Streaming<OutputEvent>,
    )> {
        let entry = self.entry_for_pane(pane)?;
        let mut stream_client = entry.stream_client.as_ref()
            .ok_or_else(|| anyhow::anyhow!("addon '{}' does not support output streaming", pane))?
            .clone();
        let stream = stream_client
            .subscribe_output(SubscribeRequest { pane_id })
            .await
            .map_err(|e| anyhow::anyhow!("subscribe_output failed: {}", e))?
            .into_inner();

        let (tx, _rx) = broadcast::channel(256);

        Ok((tx, stream))
    }

    pub async fn write_input(&self, pane: &str, pane_id: i32, data: &[u8]) -> Result<()> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();

        client
            .execute_command(CommandRequest {
                pane_id,
                command: "input".to_string(),
                payload: data.to_vec(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("write_input failed: {}", e))?;

        Ok(())
    }

    pub fn list_addons(&self) -> Vec<AddonInfo> {
        self.addons
            .values()
            .map(|entry| {
                let mut commands: Vec<CommandInfo> = entry.manifest.command.iter().map(|c| CommandInfo {
                    name: c.name.clone(),
                    description: c.description.clone(),
                    pane: String::new(),
                }).collect();
                let mut collections: Vec<(String, String)> = entry.manifest.collection.iter().map(|c| (c.id.clone(), c.name.clone())).collect();
                for pane in &entry.manifest.pane {
                    for cmd in &pane.command {
                        commands.push(CommandInfo {
                            name: cmd.name.clone(),
                            description: cmd.description.clone(),
                            pane: pane.name.clone(),
                        });
                    }
                    if let Some(ref collection) = pane.collection {
                        // Add pane collection if not already present
                        if !collections.iter().any(|(id, _)| id == collection) {
                            collections.push((collection.clone(), collection.clone()));
                        }
                    }
                }
                AddonInfo {
                    id: entry.manifest.id.clone(),
                    name: entry.manifest.name.clone(),
                    version: entry.manifest.version.clone(),
                    description: entry.manifest.description.clone(),
                    author: entry.manifest.author.clone(),
                    commands,
                    collections,
                    panes: entry.manifest.pane.iter().map(|p| p.name.clone()).collect(),
                    events: entry.manifest.event.iter().map(|e| EventInfo {
                        event_type: e.event_type.clone(),
                    }).collect(),
                }
            })
            .collect()
    }

    pub async fn shutdown(&mut self) {
        for (kind, mut entry) in self.addons.drain() {
            tracing::info!("Shutting down addon: {}", kind);
            if let Some(mut child) = entry.child.take() {
                let _ = child.kill().await;
            }
        }
        let addon_dir = std::env::temp_dir().join("maal-addons");
        if let Err(e) = std::fs::remove_dir_all(&addon_dir) {
            tracing::warn!("Failed to remove addon socket directory: {}", e);
        }
    }

    fn entry_for_pane(&self, pane: &str) -> Result<&AddonEntry> {
        let key = self.pane_map.get(pane)
            .ok_or_else(|| anyhow::anyhow!("no addon registered for pane '{}'", pane))?;
        self.addons.get(key)
            .ok_or_else(|| anyhow::anyhow!("addon not found for key '{}'", key))
    }

    fn entry_for_id(&self, id: &str) -> Result<&AddonEntry> {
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
