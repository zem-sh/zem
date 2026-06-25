pub mod manifest;
pub mod token;

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use anyhow::Result;
use tokio::sync::broadcast;
use tonic::Request;

use maal_common::proto::Pane;
use maal_common::proto_addon_lifecycle::{
    addon_lifecycle_client::AddonLifecycleClient, BlurEvent, CommandRequest, CommandResponse,
    CreateEvent, CreateResponse, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent,
    SubscribeRequest,
};
use maal_common::PaneOutputEvent;

use manifest::AddonManifest;
use token::TokenManager;

pub struct AddonEntry {
    pub manifest: AddonManifest,
    child: Option<tokio::process::Child>,
    client: AddonLifecycleClient<tonic::transport::Channel>,
}

pub struct AddonManager {
    addons: HashMap<String, AddonEntry>,
    token_manager: TokenManager,
    db_endpoint: String,
    output_channels: HashMap<i32, broadcast::Sender<PaneOutputEvent>>,
}

impl AddonManager {
    pub async fn load_all(
        addons_dir: &Path,
        db_endpoint: &str,
        secret: &[u8],
    ) -> Result<Self> {
        let token_manager = TokenManager::new(secret);
        let mut addons = HashMap::new();
        let output_channels = HashMap::new();

        if !addons_dir.exists() {
            tracing::info!("Addon directory {} does not exist, skipping", addons_dir.display());
            return Ok(Self {
                addons,
                token_manager,
                db_endpoint: db_endpoint.to_string(),
                output_channels,
            });
        }

        let entries = match std::fs::read_dir(addons_dir) {
            Ok(e) => e,
            Err(e) => {
                tracing::error!("Failed to read addon directory {}: {}", addons_dir.display(), e);
                return Ok(Self {
                    addons,
                    token_manager,
                    db_endpoint: db_endpoint.to_string(),
                    output_channels,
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

            let kind = manifest.addon.kind.clone();
            let exec_path = manifest.executable_path(&path);

            if !exec_path.exists() {
                tracing::warn!(
                    "Addon executable not found: {} (kind: {})",
                    exec_path.display(),
                    kind
                );
                continue;
            }

            // Clean up stale socket
            let socket_path = format!("/tmp/maal-addons/{}.sock", kind);
            let _ = std::fs::remove_file(&socket_path);

            // Ensure socket directory exists
            let _ = std::fs::create_dir_all("/tmp/maal-addons");

            // Generate a scoped token for this addon
            let db_token = token_manager.mint(
                0, // pane_id=0 is a placeholder; real tokens are per-pane
                manifest.addon.db_tables.clone(),
                &manifest.addon.db_access,
            );

            // Spawn the addon process
            let mut child = match tokio::process::Command::new(&exec_path)
                .env("ADDON_SOCKET", &socket_path)
                .env("ADDON_DB_ENDPOINT", db_endpoint)
                .env("ADDON_DB_TOKEN", &db_token)
                .env("ADDON_LOG_LEVEL", "info")
                .kill_on_drop(true)
                .spawn()
            {
                Ok(c) => c,
                Err(e) => {
                    tracing::error!(
                        "Failed to spawn addon {} (kind: {}): {}",
                        manifest.addon.name,
                        kind,
                        e
                    );
                    continue;
                }
            };

            // Wait for socket to appear (up to 5 seconds)
            let connected = wait_for_socket(&socket_path, 5000).await;
            if !connected {
                tracing::error!(
                    "Addon {} (kind: {}) did not create socket {} within 5s",
                    manifest.addon.name,
                    kind,
                    socket_path
                );
                let _ = child.kill().await;
                continue;
            }

            // Connect to the addon's gRPC server
            let client = match connect_unix(&socket_path).await {
                Ok(c) => AddonLifecycleClient::new(c),
                Err(e) => {
                    tracing::error!(
                        "Failed to connect to addon {} (kind: {}): {}",
                        manifest.addon.name,
                        kind,
                        e
                    );
                    let _ = child.kill().await;
                    continue;
                }
            };

            tracing::info!(
                "Loaded addon: {} (kind: {}, version: {})",
                manifest.addon.name,
                kind,
                manifest.addon.version
            );

            addons.insert(kind, AddonEntry {
                manifest,
                child: Some(child),
                client,
            });
        }

        Ok(Self {
            addons,
            token_manager,
            db_endpoint: db_endpoint.to_string(),
            output_channels,
        })
    }

    pub async fn on_create(
        &self,
        pane_id: i32,
        tab_id: i32,
        workspace_id: i32,
        cwd: Option<&str>,
        extra: &str,
        kind: &str,
    ) -> Result<String> {
        let entry = self.entry_for_kind(kind)?;
        let db_token = self.token_manager.mint(
            pane_id,
            entry.manifest.addon.db_tables.clone(),
            &entry.manifest.addon.db_access,
        );

        let mut client = entry.client.clone();
        let resp = client
            .on_create(CreateEvent {
                pane_id,
                tab_id,
                workspace_id,
                cwd: cwd.unwrap_or("").to_string(),
                extra: extra.to_string(),
                db_token,
                db_endpoint: self.db_endpoint.clone(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_create failed: {}", e))?;

        Ok(resp.into_inner().extra)
    }

    pub async fn on_destroy(&self, kind: &str, pane_id: i32, reason: &str) -> Result<()> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();
        client
            .on_destroy(DestroyEvent {
                pane_id,
                reason: reason.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_destroy failed: {}", e))?;
        Ok(())
    }

    pub async fn on_resize(
        &self,
        kind: &str,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<()> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();
        client
            .on_resize(ResizeEvent {
                pane_id,
                cols: cols as u32,
                rows: rows as u32,
                width_px: width_px as u32,
                height_px: height_px as u32,
            })
            .await
            .map_err(|e| anyhow::anyhow!("on_resize failed: {}", e))?;
        Ok(())
    }

    pub async fn on_focus(&self, kind: &str, pane_id: i32) -> Result<()> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();
        client
            .on_focus(FocusEvent { pane_id })
            .await
            .map_err(|e| anyhow::anyhow!("on_focus failed: {}", e))?;
        Ok(())
    }

    pub async fn on_blur(&self, kind: &str, pane_id: i32) -> Result<()> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();
        client
            .on_blur(BlurEvent { pane_id })
            .await
            .map_err(|e| anyhow::anyhow!("on_blur failed: {}", e))?;
        Ok(())
    }

    pub async fn execute_command(
        &self,
        kind: &str,
        pane_id: i32,
        command: &str,
        payload: &[u8],
    ) -> Result<tonic::Streaming<CommandResponse>> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();
        let stream = client
            .execute_command(CommandRequest {
                pane_id,
                command: command.to_string(),
                payload: payload.to_vec(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("execute_command failed: {}", e))?
            .into_inner();
        Ok(stream)
    }

    pub async fn init_stream(
        &self,
        kind: &str,
        pane_id: i32,
    ) -> Result<(broadcast::Sender<PaneOutputEvent>, tonic::Streaming<OutputEvent>)> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();
        let stream = client
            .subscribe_output(SubscribeRequest { pane_id })
            .await
            .map_err(|e| anyhow::anyhow!("subscribe_output failed: {}", e))?
            .into_inner();

        let (tx, _rx) = broadcast::channel(256);

        Ok((tx, stream))
    }

    pub async fn write_input(&self, kind: &str, pane_id: i32, data: &[u8]) -> Result<()> {
        let entry = self.entry_for_kind(kind)?;
        let mut client = entry.client.clone();

        // Execute a special "input" command to send data to the addon
        client.execute_command(CommandRequest {
            pane_id,
            command: "input".to_string(),
            payload: data.to_vec(),
        }).await.map_err(|e| anyhow::anyhow!("write_input failed: {}", e))?;

        Ok(())
    }

    pub fn list_addons(&self) -> Vec<AddonInfo> {
        self.addons
            .values()
            .map(|entry| AddonInfo {
                name: entry.manifest.addon.name.clone(),
                kind: entry.manifest.addon.kind.clone(),
                commands: entry.manifest.commands.keys().cloned().collect(),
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
        // Clean up socket directory
        let _ = std::fs::remove_dir_all("/tmp/maal-addons");
    }

    fn entry_for_kind(&self, kind: &str) -> Result<&AddonEntry> {
        self.addons
            .get(kind)
            .ok_or_else(|| anyhow::anyhow!("no addon registered for pane kind '{}'", kind))
    }
}

pub struct AddonInfo {
    pub name: String,
    pub kind: String,
    pub commands: Vec<String>,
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
