pub mod commands;
pub mod info;
pub mod manifest;
pub mod stream_manager;
pub mod streaming;

use std::collections::{HashMap, HashSet};
#[allow(unused_imports)]
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex as StdMutex};

use anyhow::{anyhow, Result};
use tokio::sync::Mutex;
use zem_addon_protocol::JsonClient;

use crate::constant::paths::get_runtime_dir;
use crate::db::Database;

use manifest::AddonManifest;
use stream_manager::PaneStreamManager;

pub use commands::{parse_operation_response, AddonMeta, OperationDispatch, OperationResponse};
pub use info::*;
pub use manifest::{OperationKind, OperationScope};
pub use zem_addon_protocol::AddonError;

/// Canonical id of zem's core addon (github.com/zem-sh/base). It ships every
/// first-party pane and is installed like any other addon — the id, not a
/// build-time bundling, is what marks it as core.
pub const CORE_ADDON_ID: &str = "sh.zem.base";

/// Outcome of a [`AddonManager::reload_all`] pass over the addon directory.
#[derive(Debug, Default, serde::Serialize)]
pub struct AddonReloadReport {
    /// Addons that were already loaded and restarted from their on-disk files.
    pub reloaded: Vec<String>,
    /// Addons found on disk that were not loaded before.
    pub added: Vec<String>,
    /// Addons left running because their files did not change and their
    /// process is healthy.
    pub unchanged: Vec<String>,
    /// Addons that were loaded but whose directory disappeared from disk.
    pub removed: Vec<String>,
    /// Directories that could not be started; the running version, if any, is
    /// left untouched.
    pub failed: Vec<AddonReloadFailure>,
}

#[derive(Debug, serde::Serialize)]
pub struct AddonReloadFailure {
    /// Directory the failed addon was read from.
    pub path: String,
    pub error: String,
}

const APP_EVENT_QUEUE_CAPACITY: usize = 64;
const APP_EVENT_DEADLINE: std::time::Duration = std::time::Duration::from_secs(5);

struct QueuedAppEvent {
    event_type: String,
    payload: serde_json::Value,
    deadline: tokio::time::Instant,
}

/// One worker and at most 64 waiting observations per process generation.
struct AppEventQueue {
    sender: tokio::sync::mpsc::Sender<QueuedAppEvent>,
    worker: tokio::task::JoinHandle<()>,
}

impl AppEventQueue {
    fn new(addon_id: String, client: JsonClient) -> Self {
        let (sender, mut receiver) =
            tokio::sync::mpsc::channel::<QueuedAppEvent>(APP_EVENT_QUEUE_CAPACITY);
        let worker = tokio::spawn(async move {
            while let Some(event) = receiver.recv().await {
                if tokio::time::Instant::now() >= event.deadline {
                    tracing::warn!(addon = %addon_id, event_type = %event.event_type,
                        "dropping expired observational app event");
                    continue;
                }
                // Cancellation resets this dedicated connection; the transport
                // also bounds each request and never retries an uncertain send.
                let result = tokio::time::timeout_at(
                    event.deadline,
                    client.request(
                        "on_app_event",
                        serde_json::json!({
                            "event_type": event.event_type,
                            "payload": event.payload,
                        }),
                    ),
                )
                .await;
                match result {
                    Ok(Ok(_)) => {}
                    Ok(Err(error)) => {
                        tracing::warn!(addon = %addon_id,
                            event_type = %event.event_type, error = %error,
                            "observational app event delivery failed");
                        if error.downcast_ref::<AddonError>().is_none() {
                            tracing::warn!(addon = %addon_id, dropped = receiver.len(),
                                "stopping observational delivery after uncertain transport failure");
                            break;
                        }
                    }
                    Err(_) => {
                        tracing::warn!(addon = %addon_id,
                            event_type = %event.event_type, dropped = receiver.len(),
                            "observational app event deadline exceeded; stopping delivery for this process");
                        // A cancelled RPC may still be executing in the addon.
                        // Do not accumulate hung handlers by reconnecting.
                        break;
                    }
                }
            }
        });
        Self { sender, worker }
    }
}

impl Drop for AppEventQueue {
    fn drop(&mut self) {
        self.worker.abort();
    }
}

pub struct AddonEntry {
    pub manifest: AddonManifest,
    /// Directory the addon was loaded from. Reload compares it against the
    /// directories currently on disk to find addons that were removed.
    dir: PathBuf,
    /// Fingerprint of the files the addon was started from. Reload restarts
    /// the addon only when this no longer matches what is on disk.
    fingerprint: Option<u64>,
    child: tokio::sync::Mutex<Option<tokio::process::Child>>,
    pub(crate) client: JsonClient,
    /// Keystrokes travel here instead of on `client`.
    ///
    /// `JsonClient` holds one connection for a whole request/response round
    /// trip, so every request to an addon is serialized behind the one in
    /// flight: a slow query (a history read, a tab save) delayed the next
    /// keystroke by however long it took — measured at ~180 ms per input round
    /// trip while the addon's own handler finished in under 20 ms. The SDK
    /// serves each connection in its own task, so a second connection keeps
    /// input off that queue.
    pub(crate) input_client: JsonClient,
    app_events: Option<AppEventQueue>,
}

impl AddonEntry {
    fn enqueue_app_event(&self, event_type: &str, payload: &serde_json::Value) {
        let Some(queue) = &self.app_events else {
            return;
        };
        if let Err(error) = queue.sender.try_send(QueuedAppEvent {
            event_type: event_type.to_string(),
            payload: payload.clone(),
            deadline: tokio::time::Instant::now() + APP_EVENT_DEADLINE,
        }) {
            tracing::warn!(addon = %self.manifest.id, event_type, error = %error,
                "dropping observational app event");
        }
    }

    /// Whether the addon's child process is still alive. A crashed or reaped
    /// process reads as not running, which reload treats as needing a restart.
    async fn is_running(&self) -> bool {
        let mut child = self.child.lock().await;
        match child.as_mut() {
            Some(child) => matches!(child.try_wait(), Ok(None)),
            None => false,
        }
    }
}

/// Load-state of the addon fleet, guarded as one unit so addons can be
/// hot-loaded and hot-unloaded (install/uninstall/update without a server
/// restart) while requests keep flowing.
struct AddonState {
    addons: HashMap<String, Arc<AddonEntry>>,
    /// Pane id (`<addon id>:<pane name>`) → the short key of the addon that
    /// provides it. Panes are addressed by id everywhere; the bare pane name
    /// is only the addon-facing half of it.
    pane_map: HashMap<String, String>,
    /// Default icon per pane id, declared in each addon's manifest. Used to
    /// give newly created panes a relevant icon when the client doesn't send
    /// an explicit one.
    pane_icons: HashMap<String, String>,
}

pub struct AddonManager {
    /// Held only for short, non-`await` sections (lookups and catalog edits);
    /// process spawns and kills happen outside the guard so addon RPCs and
    /// streams are never stalled.
    state: StdMutex<AddonState>,
    pub(crate) active_sessions: Arc<Mutex<HashMap<String, HashSet<i32>>>>,
    /// Serialises "does this pane need a session?" with creating one, so two
    /// attaches to the same pane cannot both start a PTY on it.
    session_create_lock: Mutex<()>,
    /// Serializes stream-kind ownership checks with stream registration.
    stream_attach_lock: Mutex<()>,
    pub(crate) stream_manager: Arc<PaneStreamManager>,
    /// Runtime status state keyed by (addon_id, status_id).
    pub(crate) runtime_statuses: Arc<Mutex<HashMap<(String, String), RuntimeStatus>>>,
    /// Addon short keys that stopped responding. Dead addons are skipped so a
    /// crashed addon degrades gracefully instead of disrupting the host.
    dead_addons: Arc<Mutex<HashSet<String>>>,
    /// In-process mirror of every app event delivered to addons. Always `None`
    /// in production — tests attach a tap here to observe `fire_app_event`
    /// payloads without spawning real addon processes.
    app_event_tap: Option<tokio::sync::broadcast::Sender<crate::types::Event>>,
    /// Captured at construction so installs/uninstalls can spawn and kill
    /// addon processes at runtime. Empty in manifest-only (CLI) managers,
    /// which never spawn processes.
    addons_dir: PathBuf,
    db_endpoint: String,
    log_level: String,
}

impl AddonManager {
    fn new(
        addons: HashMap<String, Arc<AddonEntry>>,
        pane_map: HashMap<String, String>,
        pane_icons: HashMap<String, String>,
        addons_dir: PathBuf,
        db_endpoint: String,
        log_level: String,
    ) -> Self {
        Self {
            state: StdMutex::new(AddonState {
                addons,
                pane_map,
                pane_icons,
            }),
            active_sessions: Arc::new(Mutex::new(HashMap::new())),
            session_create_lock: Mutex::new(()),
            stream_attach_lock: Mutex::new(()),
            stream_manager: Arc::new(PaneStreamManager::new()),
            runtime_statuses: Arc::new(Mutex::new(HashMap::new())),
            dead_addons: Arc::new(Mutex::new(HashSet::new())),
            app_event_tap: None,
            addons_dir,
            db_endpoint,
            log_level,
        }
    }

    /// Short-lived guard access with poison recovery — the state stays
    /// structurally valid even if a panic occurred while updating it.
    fn state(&self) -> std::sync::MutexGuard<'_, AddonState> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Snapshot of the currently loaded addon entries (cheap: clones `Arc`s).
    pub fn entries(&self) -> Vec<Arc<AddonEntry>> {
        self.state().addons.values().cloned().collect()
    }

    pub async fn load_all(addons_dir: &Path, db_endpoint: &str, log_level: &str) -> Result<Self> {
        // Remove socket directories left by crashed servers, but never a live
        // server's directory: concurrent instances share the temp directory.
        cleanup_stale_runtime_dirs();

        if !addons_dir.exists() {
            tracing::info!(
                "Addon directory {} does not exist, skipping",
                addons_dir.display()
            );
            return Ok(Self::new(
                HashMap::new(),
                HashMap::new(),
                HashMap::new(),
                addons_dir.to_path_buf(),
                db_endpoint.to_string(),
                log_level.to_string(),
            ));
        }

        let entries = match tokio::fs::read_dir(addons_dir).await {
            Ok(e) => e,
            Err(e) => {
                tracing::error!(
                    "Failed to read addon directory {}: {}",
                    addons_dir.display(),
                    e
                );
                return Ok(Self::new(
                    HashMap::new(),
                    HashMap::new(),
                    HashMap::new(),
                    addons_dir.to_path_buf(),
                    db_endpoint.to_string(),
                    log_level.to_string(),
                ));
            }
        };

        let mut addons = HashMap::new();
        let mut pane_map = HashMap::new();
        let mut pane_icons = HashMap::new();

        let mut entries_stream = entries;
        while let Some(entry) = entries_stream.next_entry().await? {
            let path = entry.path();
            if !path.is_dir() || is_staging_directory(&path) {
                continue;
            }
            if let Some(entry) = load_single_addon(
                &path,
                db_endpoint,
                log_level,
                &mut pane_map,
                &mut pane_icons,
            )
            .await?
            {
                addons.insert(entry.0, Arc::new(entry.1));
            }
        }

        Ok(Self::new(
            addons,
            pane_map,
            pane_icons,
            addons_dir.to_path_buf(),
            db_endpoint.to_string(),
            log_level.to_string(),
        ))
    }

    pub fn empty() -> Self {
        Self::new(
            HashMap::new(),
            HashMap::new(),
            HashMap::new(),
            PathBuf::new(),
            String::new(),
            String::new(),
        )
    }

    /// Build a pane-kind catalog from installed addon manifests without
    /// spawning addon processes. This is used by local CLI commands that write
    /// through the shared database; it applies the same executable-presence
    /// rule as the live server loader without requiring the server's internal
    /// addon socket.
    pub fn from_installed_manifests(addons_dir: &Path) -> Result<Self> {
        if !addons_dir.exists() {
            return Ok(Self::empty());
        }

        let mut pane_map = HashMap::new();
        let mut pane_icons = HashMap::new();
        for entry in std::fs::read_dir(addons_dir)? {
            let path = entry?.path();
            if !path.is_dir() || is_staging_directory(&path) {
                continue;
            }
            let manifest = match AddonManifest::load(&path) {
                Ok(manifest) => manifest,
                Err(error) => {
                    tracing::warn!(
                        "Failed to load addon manifest in {}: {}",
                        path.display(),
                        error
                    );
                    continue;
                }
            };
            if let Err(error) = manifest.validate_compatibility() {
                tracing::warn!("Skipping incompatible addon {}: {}", manifest.id, error);
                continue;
            }
            if !manifest.executable_path(&path).exists() {
                continue;
            }
            let short_key = manifest.short_key().to_string();
            for pane in &manifest.pane {
                let id = pane.id(&manifest.id);
                if pane_map.insert(id.clone(), short_key.clone()).is_some() {
                    return Err(anyhow!("duplicate pane id '{}'", id));
                }
                if !pane.icon.is_empty() {
                    pane_icons.insert(id, pane.icon.clone());
                }
            }
        }

        Ok(Self::new(
            HashMap::new(),
            pane_map,
            pane_icons,
            addons_dir.to_path_buf(),
            String::new(),
            String::new(),
        ))
    }

    /// Test-only constructor: attach an in-process tap that receives a copy of
    /// every app event `fire_app_event` delivers to addon processes.
    #[cfg(test)]
    pub fn with_event_tap(tap: tokio::sync::broadcast::Sender<crate::types::Event>) -> Self {
        let mut manager = Self::empty();
        manager.app_event_tap = Some(tap);
        manager
    }

    /// Test-only manifest registration for host RPC tests that need a loaded
    /// addon declaration without spawning a process.
    #[cfg(test)]
    pub(crate) fn register_manifest_for_test(&self, manifest: AddonManifest) {
        self.register_manifest_with_socket_for_test(
            manifest,
            "/nonexistent-test-addon.sock".to_string(),
        );
    }

    /// Like [`register_manifest_for_test`] but points the test add-on client at
    /// a mock socket for operation dispatch tests.
    #[cfg(test)]
    pub(crate) fn register_manifest_with_socket_for_test(
        &self,
        manifest: AddonManifest,
        socket_path: String,
    ) {
        let short_key = manifest.short_key().to_string();
        let entry = Arc::new(AddonEntry {
            manifest,
            dir: PathBuf::new(),
            fingerprint: None,
            child: Mutex::new(None),
            client: JsonClient::new(socket_path.clone()),
            input_client: JsonClient::new(socket_path),
            app_events: None,
        });
        self.state().addons.insert(short_key, entry);
    }

    pub(crate) async fn is_dead(&self, short_key: &str) -> bool {
        self.dead_addons.lock().await.contains(short_key)
    }

    pub(crate) async fn mark_dead(&self, short_key: &str) {
        tracing::warn!("addon '{}' marked dead (stopped responding)", short_key);
        self.dead_addons.lock().await.insert(short_key.to_string());
        // Its pane sessions died with the process, so the next attach to one of
        // them has to start a new session instead of joining the record.
        let kinds: Vec<String> = {
            let state = self.state();
            state
                .pane_map
                .iter()
                .filter(|(_, key)| key.as_str() == short_key)
                .map(|(id, _)| id.clone())
                .collect()
        };
        let mut sessions = self.active_sessions.lock().await;
        for kind in kinds {
            sessions.remove(&kind);
        }
    }

    /// Send a request to an addon process, degrading gracefully when the addon
    /// has crashed. A transport-level failure marks the addon dead so every
    /// subsequent call fast-fails with a coded `AddonError` instead of
    /// surfacing raw connection errors.
    pub(crate) async fn client_request(
        &self,
        short_key: &str,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        self.request_on(short_key, method, params, false).await
    }

    /// Send a latency-sensitive request on the addon's dedicated input
    /// connection, so it never waits behind a query on the shared one.
    pub(crate) async fn input_request(
        &self,
        short_key: &str,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        self.request_on(short_key, method, params, true).await
    }

    /// Send pane input as a binary frame on the dedicated input connection.
    /// Only used for addons whose manifest requires protocol 9 or newer.
    pub(crate) async fn input_write(
        &self,
        short_key: &str,
        meta: &zem_addon_protocol::InputRequestMeta,
        data: &[u8],
    ) -> Result<(), AddonError> {
        if self.is_dead(short_key).await {
            return Err(AddonError::process_dead(format!(
                "addon '{}' is unavailable (it stopped responding)",
                short_key
            )));
        }
        let entry: Arc<AddonEntry> = {
            let state = self.state();
            state.addons.get(short_key).cloned().ok_or_else(|| {
                AddonError::process_dead(format!("addon '{}' is unavailable", short_key))
            })?
        };
        match entry.input_client.write_input(meta, data).await {
            Ok(_) => Ok(()),
            Err(e) => {
                if let Some(ae) = e.downcast_ref::<AddonError>() {
                    return Err(ae.clone());
                }
                self.mark_dead(short_key).await;
                Err(AddonError::process_dead(format!(
                    "addon '{}' stopped responding: {:#}",
                    short_key, e
                )))
            }
        }
    }

    async fn request_on(
        &self,
        short_key: &str,
        method: &str,
        params: serde_json::Value,
        input: bool,
    ) -> Result<serde_json::Value, AddonError> {
        if self.is_dead(short_key).await {
            return Err(AddonError::process_dead(format!(
                "addon '{}' is unavailable (it stopped responding)",
                short_key
            )));
        }

        let entry: Arc<AddonEntry> = {
            let state = self.state();
            state.addons.get(short_key).cloned().ok_or_else(|| {
                AddonError::process_dead(format!("addon '{}' is unavailable", short_key))
            })?
        };

        let client = if input {
            &entry.input_client
        } else {
            &entry.client
        };
        match client.request(method, params).await {
            Ok(v) => Ok(v),
            Err(e) => {
                // A coded error returned by the addon itself (e.g. unknown
                // command) is passed through with its code preserved.
                if let Some(ae) = e.downcast_ref::<AddonError>() {
                    return Err(ae.clone());
                }
                // Otherwise the addon process likely died — mark it dead.
                self.mark_dead(short_key).await;
                Err(AddonError::process_dead(format!(
                    "addon '{}' stopped responding: {:#}",
                    short_key, e
                )))
            }
        }
    }

    pub(crate) fn entry_for_pane(&self, pane: &str) -> Result<Arc<AddonEntry>> {
        // `pane` is a pane id; the map is keyed by it.
        let state = self.state();
        let key = state
            .pane_map
            .get(pane)
            .ok_or_else(|| anyhow!("no addon registered for pane '{}'", pane))?
            .clone();
        state
            .addons
            .get(&key)
            .cloned()
            .ok_or_else(|| anyhow!("addon not found for key '{}'", key))
    }

    /// Whether the exact addon pane owns an HTTP origin served through
    /// `Pane::serve`. The pane kind, not a client-supplied addon name, decides.
    pub fn pane_serves_origin(&self, pane: &str) -> bool {
        self.entry_for_pane(pane).is_ok_and(|entry| {
            entry.manifest.pane.iter().any(|candidate| {
                candidate.serves_origin && candidate.id(&entry.manifest.id) == pane
            })
        })
    }

    pub(crate) fn entry_for_id(&self, id: &str) -> Result<Arc<AddonEntry>> {
        let state = self.state();
        state
            .addons
            .values()
            .find(|e| e.manifest.id == id || e.manifest.short_key() == id)
            .cloned()
            .ok_or_else(|| anyhow!("no addon with id '{}'", id))
    }

    pub fn stream_manager(&self) -> &Arc<PaneStreamManager> {
        &self.stream_manager
    }

    /// The default icon an addon declares for a pane, in the client's icon
    /// format (e.g. `nerd:terminal`, `emoji:📝`), or `None` when the addon
    /// declares none. The server stores this on newly created panes that don't
    /// specify an explicit icon.
    pub fn default_pane_icon(&self, pane_id: &str) -> Option<String> {
        self.state().pane_icons.get(pane_id).cloned()
    }

    /// Whether the server has a loaded addon that declares this pane id. Pane
    /// ids are server-owned; frontend descriptors do not make a pane creatable
    /// by themselves.
    pub fn has_pane_id(&self, pane_id: &str) -> bool {
        self.state().pane_map.contains_key(pane_id)
    }

    /// Whether a loaded addon currently provides this qualified layout id.
    pub fn has_layout(&self, layout_type: &str) -> bool {
        self.layout_owner(layout_type).is_some()
    }

    /// Layout engines declared by loaded addons, as `(id, title)` pairs.
    pub fn list_layouts(&self) -> Vec<(String, String)> {
        let mut out = Vec::new();
        for entry in self.entries() {
            for layout in &entry.manifest.layout {
                let id = layout.id(&entry.manifest.id);
                let title = if layout.title.is_empty() {
                    layout.name.clone()
                } else {
                    layout.title.clone()
                };
                out.push((id, title));
            }
        }
        out.sort_by(|a, b| a.0.cmp(&b.0));
        out
    }

    /// Dispatch a layout-engine method to the addon that owns `layout_type`.
    pub async fn layout_request(
        &self,
        layout_type: &str,
        method: &str,
        mut params: serde_json::Value,
    ) -> Result<serde_json::Value, AddonError> {
        let (short_key, layout_name) = self.layout_owner(layout_type).ok_or_else(|| {
            AddonError::process_dead(format!("layout engine '{layout_type}' is unavailable"))
        })?;
        if let Some(obj) = params.as_object_mut() {
            obj.insert("layout".into(), serde_json::Value::String(layout_name));
        }
        self.client_request(&short_key, method, params).await
    }

    fn layout_owner(&self, layout_type: &str) -> Option<(String, String)> {
        let (addon_id, name) = layout_type.split_once(':')?;
        let state = self.state();
        for (short_key, entry) in &state.addons {
            if entry.manifest.id == addon_id
                && entry
                    .manifest
                    .layout
                    .iter()
                    .any(|layout| layout.name == name)
            {
                return Some((short_key.clone(), name.to_string()));
            }
        }
        None
    }

    /// Qualify stored pane kinds written before pane ids existed. Panes are
    /// identified by `<addon id>:<pane name>` everywhere now, but rows created
    /// earlier still hold the bare name (e.g. `terminal`). Run once at startup
    /// to rewrite them from the loaded catalog. A name declared by several
    /// addons resolves to the core addon when it provides that name; an
    /// ambiguous name with no core owner is left untouched rather than guessed.
    pub async fn repair_pane_kinds(&self, db: &Database) -> Result<u64> {
        let mut by_name: HashMap<String, Vec<String>> = HashMap::new();
        {
            let state = self.state();
            for id in state.pane_map.keys() {
                by_name
                    .entry(crate::types::pane_name(id).to_string())
                    .or_default()
                    .push(id.clone());
            }
        }

        let core_prefix = format!("{}:", CORE_ADDON_ID);
        let mut total = 0u64;
        for (name, ids) in by_name {
            let id = match ids.as_slice() {
                [id] => id.clone(),
                _ => match ids.iter().find(|id| id.starts_with(&core_prefix)) {
                    Some(id) => id.clone(),
                    None => continue,
                },
            };
            total += db.qualify_pane_kind(&name, &id).await?;
        }
        if total > 0 {
            tracing::info!(updated = total, "qualified legacy pane kinds");
        }
        Ok(total)
    }

    /// Clear the user-facing `icon` on panes where it is just the pane kind's
    /// declared default (auto-applied at creation) while a dynamic temp icon
    /// is active — the temp icon must win the resolved display; only a
    /// genuinely user-chosen icon may override it. Run once at startup so
    /// panes that predate the temp-icon feature heal without waiting for a
    /// fresh addon write.
    pub async fn repair_pane_default_icons(&self, db: &Database) -> Result<u64> {
        let defaults: Vec<(String, String)> = {
            let state = self.state();
            state
                .pane_icons
                .iter()
                .map(|(kind, icon)| (kind.clone(), icon.clone()))
                .collect()
        };
        let mut total = 0u64;
        for (kind, default_icon) in &defaults {
            total += db.clear_default_pane_icons(kind, default_icon).await?;
        }
        if total > 0 {
            tracing::info!(
                cleared = total,
                "cleared default pane icons superseded by temp icons"
            );
        }
        Ok(total)
    }

    /// Test-only constructor: an empty manager carrying one kind→default-icon
    /// entry, for exercising the temp-icon default-resolution rules.
    #[cfg(test)]
    pub fn with_default_icon(kind: &str, icon: &str) -> Self {
        let manager = Self::empty();
        manager
            .state()
            .pane_icons
            .insert(kind.to_string(), icon.to_string());
        manager
    }

    /// Whether `id` is zem's core addon ([`CORE_ADDON_ID`]). Core addons are
    /// never uninstallable and their collections are never pruned as stale; the
    /// migration-seeded rows for the core addon must survive a flaky boot.
    pub fn is_core_addon(id: &str) -> bool {
        id == CORE_ADDON_ID
    }

    /// Kill all addon child processes and wait for them to exit.
    ///
    /// Each addon runs in its own process group (set via `process_group(0)`
    /// at spawn), so we kill the entire group to catch any grandchildren
    /// the addon may have spawned (e.g., shell processes for terminals).
    ///
    /// Sends SIGTERM to the group first, then escalates to SIGKILL after 2s.
    ///
    /// Note: hard crashes (segfault, SIGKILL of the parent) still leave
    /// orphans — this only covers graceful shutdown paths.
    pub async fn shutdown(&self) {
        let addons: Vec<(String, Arc<AddonEntry>)> = {
            let state = self.state();
            tracing::info!("Shutting down {} addon(s)...", state.addons.len());
            state
                .addons
                .iter()
                .map(|(key, entry)| (key.clone(), entry.clone()))
                .collect()
        };

        for (key, entry) in addons {
            kill_addon_child(&key, &entry).await;
        }

        tracing::info!("All addons shut down");
    }

    /// Hot-load a freshly installed or updated addon without a server restart:
    /// locate its directory by manifest id under the addons dir (GitHub
    /// installs name the directory after the release asset, which can differ
    /// from the manifest name), spawn the process and register its pane kinds.
    /// Returns the addon's short key.
    pub async fn hot_load_installed_addon(&self, addon_id: &str) -> Result<String> {
        if self.db_endpoint.is_empty() {
            anyhow::bail!("addon manager is manifest-only and cannot spawn addons");
        }
        let dir = std::fs::read_dir(&self.addons_dir)
            .map_err(|e| {
                anyhow!(
                    "failed to read addon dir {}: {}",
                    self.addons_dir.display(),
                    e
                )
            })?
            .filter_map(|entry| entry.ok().map(|e| e.path()))
            .find(|path| {
                path.is_dir()
                    && !is_staging_directory(path)
                    && AddonManifest::load(path)
                        .map(|manifest| manifest.id == addon_id || manifest.short_key() == addon_id)
                        .unwrap_or(false)
            })
            .ok_or_else(|| {
                anyhow!(
                    "addon '{}' not found under {}",
                    addon_id,
                    self.addons_dir.display()
                )
            })?;
        self.hot_load_addon_dir(&dir).await
    }

    async fn hot_load_addon_dir(&self, dir: &Path) -> Result<String> {
        let replacement_key = AddonManifest::load(dir)
            .map_err(|error| anyhow!("failed to read addon manifest: {error}"))?
            .short_key()
            .to_string();
        // Spawn without holding the state lock: load_single_addon waits up to
        // 5s for the addon socket and must not stall in-flight addon RPCs.
        let (mut pane_map, mut pane_icons) = {
            let state = self.state();
            let mut pane_map = state.pane_map.clone();
            pane_map.retain(|_, key| key != &replacement_key);
            let mut pane_icons = state.pane_icons.clone();
            pane_icons.retain(|pane_id, _| pane_map.contains_key(pane_id));
            (pane_map, pane_icons)
        };
        let loaded = load_single_addon(
            dir,
            &self.db_endpoint,
            &self.log_level,
            &mut pane_map,
            &mut pane_icons,
        )
        .await?;
        let Some((short_key, entry)) = loaded else {
            anyhow::bail!(
                "addon at {} failed to start (see server logs)",
                dir.display()
            );
        };
        let manifest = entry.manifest.clone();
        let entry = Arc::new(entry);

        // Critical section: re-check conflicts against the live catalog (the
        // snapshot may be stale) and commit. No awaits while the guard is held.
        let pane_ids: Vec<String> = manifest
            .pane
            .iter()
            .map(|pane| pane.id(&manifest.id))
            .collect();
        let (conflict, replaced) = {
            let mut state = self.state();
            let conflicting = pane_ids.iter().find(|id| {
                state
                    .pane_map
                    .get(*id)
                    .is_some_and(|existing| *existing != short_key)
            });
            if let Some(id) = conflicting {
                let existing = state.pane_map.get(id).cloned().unwrap_or_default();
                (Some((id.clone(), existing)), None)
            } else {
                // Drop the previous catalog for this key (an update may change
                // panes), then insert the ids this manifest currently provides.
                state.pane_map.retain(|_, key| *key != short_key);
                let provided: HashSet<String> = state.pane_map.keys().cloned().collect();
                state.pane_icons.retain(|id, _| provided.contains(id));
                let replaced = state.addons.insert(short_key.clone(), entry.clone());
                for (pane, id) in manifest.pane.iter().zip(&pane_ids) {
                    state.pane_map.insert(id.clone(), short_key.clone());
                    if !pane.icon.is_empty() {
                        state.pane_icons.insert(id.clone(), pane.icon.clone());
                    }
                }
                (None, replaced)
            }
        };
        if let Some((pane, existing)) = conflict {
            kill_addon_child(&short_key, &entry).await;
            anyhow::bail!(
                "pane id '{}' conflicts with loaded addon '{}'",
                pane,
                existing
            );
        }
        if let Some(replaced) = replaced {
            kill_addon_child(&short_key, &replaced).await;
        }
        self.dead_addons.lock().await.remove(&short_key);
        // The freshly started process has no pane sessions. Leaving the host's
        // records in place would make the next attach join a session that is
        // gone, and the pane would sit there with a dead stream.
        {
            let mut sessions = self.active_sessions.lock().await;
            for id in &pane_ids {
                sessions.remove(id);
            }
        }
        tracing::info!(
            "Loaded addon without restart: {} (id: {}, version: {})",
            manifest.name,
            manifest.id,
            manifest.version
        );
        Ok(short_key)
    }

    /// Hot-unload an addon without a server restart (uninstall/update): drop
    /// it from the catalog, forget its runtime state and kill its process.
    /// Accepts the manifest id or the short key.
    pub async fn hot_unload_addon(&self, addon_id: &str) -> Result<()> {
        let removed = {
            let mut state = self.state();
            let short_key = state
                .addons
                .iter()
                .find(|(_, entry)| {
                    entry.manifest.id == addon_id || entry.manifest.short_key() == addon_id
                })
                .map(|(key, _)| key.clone())
                .ok_or_else(|| anyhow!("addon '{}' is not loaded", addon_id))?;
            let entry = state
                .addons
                .remove(&short_key)
                .expect("entry found above must exist");
            let pane_kinds: Vec<String> = entry
                .manifest
                .pane
                .iter()
                .map(|pane| pane.id(&entry.manifest.id))
                .collect();
            for kind in &pane_kinds {
                state.pane_map.remove(kind);
                state.pane_icons.remove(kind);
            }
            (short_key, entry, pane_kinds)
        };
        let (short_key, entry, pane_kinds) = removed;

        // Forget runtime state scoped to the removed addon.
        self.dead_addons.lock().await.remove(&short_key);
        {
            let mut statuses = self.runtime_statuses.lock().await;
            statuses.retain(|(id, _), _| *id != entry.manifest.id);
        }
        {
            let mut sessions = self.active_sessions.lock().await;
            for kind in &pane_kinds {
                sessions.remove(kind);
            }
        }

        kill_addon_child(&short_key, &entry).await;
        tracing::info!(
            "Unloaded addon without restart: {} (id: {})",
            entry.manifest.name,
            entry.manifest.id
        );
        Ok(())
    }

    /// Reconcile the running addon fleet with what is on disk, without a
    /// server restart: restart every addon from its directory so code and
    /// manifest changes take effect, pick up directories added by hand, and
    /// unload addons whose directory disappeared.
    ///
    /// A directory that fails to start (missing binary, invalid manifest, a
    /// version mismatch) is reported as a failure and leaves any running
    /// version of that addon untouched, so a broken build never takes a
    /// working addon down.
    ///
    /// `force` restarts every loaded addon even when its files and process are
    /// unchanged, which development needs when a rebuilt binary happens to be
    /// byte-identical or a change lives outside the fingerprinted files.
    pub async fn reload_all(&self, force: bool) -> Result<AddonReloadReport> {
        if self.db_endpoint.is_empty() {
            anyhow::bail!("addon manager is manifest-only and cannot spawn addons");
        }
        if self.addons_dir.as_os_str().is_empty() {
            anyhow::bail!("addon manager has no addon directory");
        }
        if !self.addons_dir.exists() {
            anyhow::bail!(
                "addon directory {} does not exist",
                self.addons_dir.display()
            );
        }

        let loaded: HashMap<String, Arc<AddonEntry>> = {
            let state = self.state();
            state
                .addons
                .values()
                .map(|entry| (entry.manifest.id.clone(), entry.clone()))
                .collect()
        };

        let mut dirs: Vec<PathBuf> = std::fs::read_dir(&self.addons_dir)?
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| path.is_dir() && !is_staging_directory(path))
            .collect();
        dirs.sort();

        let mut report = AddonReloadReport::default();
        // Manifest ids the on-disk directories claim. A running addon whose
        // old directory was renamed is still provided for, so it must not be
        // unloaded after the reload.
        let mut on_disk_ids: HashSet<String> = HashSet::new();
        for dir in dirs {
            let manifest = match AddonManifest::load(&dir) {
                Ok(manifest) => manifest,
                Err(error) => {
                    // Keep the running process: a half-written manifest must
                    // not take a working addon down.
                    report.failed.push(AddonReloadFailure {
                        path: dir.display().to_string(),
                        error,
                    });
                    continue;
                }
            };
            on_disk_ids.insert(manifest.id.clone());

            // Restart only when the running process is unhealthy or the files
            // it started from changed. A routine sync must not tear down
            // unrelated addons (the core addon carries every pane).
            if let Some(entry) = loaded.get(&manifest.id) {
                let healthy =
                    !self.is_dead(entry.manifest.short_key()).await && entry.is_running().await;
                let unchanged = !force
                    && entry.dir == dir
                    && entry.fingerprint.is_some()
                    && entry.fingerprint == addon_fingerprint(&dir, &manifest)
                    && healthy;
                if unchanged {
                    report.unchanged.push(manifest.id);
                    continue;
                }
            }

            let was_loaded = loaded.contains_key(&manifest.id);
            match self.hot_load_addon_dir(&dir).await {
                Ok(_) if was_loaded => report.reloaded.push(manifest.id),
                Ok(_) => report.added.push(manifest.id),
                Err(error) => report.failed.push(AddonReloadFailure {
                    path: dir.display().to_string(),
                    error: error.to_string(),
                }),
            }
        }

        // Unload addons that are no longer provided by any directory. A
        // directory with an unreadable manifest keeps its running addon: the
        // operator may be mid-edit, and the failure is already reported.
        let mut stale: Vec<String> = {
            let state = self.state();
            state
                .addons
                .values()
                .filter(|entry| {
                    if on_disk_ids.contains(&entry.manifest.id) {
                        return false;
                    }
                    if !entry.dir.exists() {
                        return true;
                    }
                    match AddonManifest::load(&entry.dir) {
                        // The directory now holds a different addon.
                        Ok(manifest) => manifest.id != entry.manifest.id,
                        // Broken on-disk copy: keep the working process.
                        Err(_) => false,
                    }
                })
                .map(|entry| entry.manifest.id.clone())
                .collect()
        };
        stale.sort();
        for id in stale {
            match self.hot_unload_addon(&id).await {
                Ok(()) => report.removed.push(id),
                Err(error) => report.failed.push(AddonReloadFailure {
                    path: self.addons_dir.display().to_string(),
                    error: format!("failed to unload '{}': {}", id, error),
                }),
            }
        }

        tracing::info!(
            reloaded = report.reloaded.len(),
            added = report.added.len(),
            unchanged = report.unchanged.len(),
            removed = report.removed.len(),
            failed = report.failed.len(),
            "addons reloaded from disk"
        );
        Ok(report)
    }
}

/// SIGTERM an addon's process group, escalating to SIGKILL after 2s. Each
/// addon runs in its own process group (set via `process_group(0)` at spawn),
/// so the group is signalled to also catch grandchildren (e.g. shells spawned
/// by the terminal addon).
async fn kill_addon_child(key: &str, entry: &AddonEntry) {
    if let Some(queue) = &entry.app_events {
        queue.worker.abort();
    }
    let mut guard = entry.child.lock().await;
    let Some(mut child) = guard.take() else {
        tracing::debug!("Addon '{}' has no running process — skipping kill", key);
        return;
    };
    drop(guard);

    let pid = match child.id() {
        Some(p) => p as i32,
        None => {
            tracing::warn!("Addon '{}' has no PID — already reaped, skipping", key);
            return;
        }
    };
    let pgid = -pid; // negative PID → process group
    tracing::info!("Killing addon '{}' (pid: {}, pgid: {})", key, pid, pgid);

    // SIGTERM the whole process group
    unsafe { libc::kill(pgid, libc::SIGTERM) };

    // Wait up to 2s for graceful exit, then SIGKILL the group
    match tokio::time::timeout(std::time::Duration::from_secs(2), child.wait()).await {
        Ok(Ok(status)) => {
            tracing::info!("Addon '{}' exited with {:?}", key, status);
        }
        Ok(Err(e)) => {
            tracing::warn!("Error waiting for addon '{}': {}", key, e);
            unsafe { libc::kill(pgid, libc::SIGKILL) };
            let _ = child.wait().await;
        }
        Err(_) => {
            tracing::warn!("Addon '{}' did not exit gracefully, sending SIGKILL", key);
            unsafe { libc::kill(pgid, libc::SIGKILL) };
            let _ = child.wait().await;
        }
    }
}

/// Remove runtime directories whose owning server process is gone. Each
/// server instance owns `$TMPDIR/zem-<pid>`, so this can never delete a live
/// instance's sockets.
fn cleanup_stale_runtime_dirs() {
    let temp_dir = std::env::temp_dir();
    let Ok(entries) = std::fs::read_dir(temp_dir) else {
        return;
    };
    let current_pid = std::process::id();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(pid) = name
            .to_str()
            .and_then(|name| name.strip_prefix("zem-"))
            .and_then(|pid| pid.parse::<u32>().ok())
        else {
            continue;
        };
        if pid == current_pid || process_exists(pid) {
            continue;
        }
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        if let Err(error) = std::fs::remove_dir_all(entry.path()) {
            if error.kind() != std::io::ErrorKind::NotFound {
                tracing::warn!(
                    "Failed to remove stale runtime directory {}: {}",
                    entry.path().display(),
                    error
                );
            }
        }
    }
}

fn process_exists(pid: u32) -> bool {
    if pid == 0 || pid > i32::MAX as u32 {
        return false;
    }
    let result = unsafe { libc::kill(pid as i32, 0) };
    result == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

async fn load_single_addon(
    path: &Path,
    db_endpoint: &str,
    log_level: &str,
    pane_map: &mut HashMap<String, String>,
    pane_icons: &mut HashMap<String, String>,
) -> Result<Option<(String, AddonEntry)>> {
    let manifest = match AddonManifest::load(path) {
        Ok(m) => m,
        Err(e) => {
            tracing::warn!("Failed to load addon manifest in {}: {}", path.display(), e);
            return Ok(None);
        }
    };

    if let Err(error) = manifest.validate_compatibility() {
        tracing::warn!("Skipping incompatible addon {}: {}", manifest.id, error);
        return Ok(None);
    }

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

    let fingerprint = addon_fingerprint(path, &manifest);

    let addon_dir = get_runtime_dir();
    // A retired entry must never reconnect to the replacement process.
    let socket_path = addon_dir.join(format!("{}.sock", uuid::Uuid::new_v4()));
    if let Err(e) = tokio::fs::remove_file(&socket_path).await {
        if e.kind() != std::io::ErrorKind::NotFound {
            tracing::warn!(
                "Failed to remove stale socket {}: {}",
                socket_path.display(),
                e
            );
        }
    }

    if let Err(e) = tokio::fs::create_dir_all(&addon_dir).await {
        tracing::error!(
            "Failed to create addon socket directory {}: {}",
            addon_dir.display(),
            e
        );
        return Ok(None);
    }

    let mut child = match tokio::process::Command::new(&exec_path)
        .env("ADDON_SOCKET", socket_path.to_str().unwrap_or_default())
        .env("ADDON_DB_ENDPOINT", db_endpoint)
        .env("ADDON_ID", manifest.short_key())
        .env("ADDON_LOG_LEVEL", log_level)
        .kill_on_drop(true)
        .process_group(0)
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

    let socket = socket_path.to_str().unwrap_or_default().to_string();
    let client = JsonClient::new(socket.clone());
    let input_client = JsonClient::new(socket.clone());

    for pane_def in &manifest.pane {
        let pane_id = pane_def.id(&manifest.id);
        if let Some(existing) = pane_map.get(&pane_id) {
            tracing::error!(
                "Pane id '{}' in addon {} conflicts with existing addon {}",
                pane_id,
                manifest.id,
                existing
            );
            let _ = child.kill().await;
            return Ok(None);
        }
        pane_map.insert(pane_id.clone(), short_key.clone());
        if !pane_def.icon.is_empty() {
            pane_icons.insert(pane_id, pane_def.icon.clone());
        }
    }

    tracing::info!(
        "Loaded addon: {} (id: {}, version: {}, panes: [{}])",
        manifest.name,
        manifest.id,
        manifest.version,
        manifest
            .pane
            .iter()
            .map(|p| p.name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    );

    let app_events = Some(AppEventQueue::new(
        manifest.id.clone(),
        JsonClient::new(socket),
    ));
    Ok(Some((
        short_key,
        AddonEntry {
            manifest,
            dir: path.to_path_buf(),
            fingerprint,
            child: tokio::sync::Mutex::new(Some(child)),
            client,
            input_client,
            app_events,
        },
    )))
}

/// Fingerprint of the files an addon is started from, so reload can tell
/// whether the on-disk version changed since it was launched. Hashing content
/// (rather than mtimes) also catches rebuilds that preserve timestamps.
fn addon_fingerprint(dir: &Path, manifest: &AddonManifest) -> Option<u64> {
    use std::hash::{Hash, Hasher};

    let manifest_bytes = std::fs::read(dir.join(manifest::MANIFEST_FILE)).ok()?;
    let binary_bytes = std::fs::read(manifest.executable_path(dir)).ok()?;
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    manifest_bytes.hash(&mut hasher);
    binary_bytes.hash(&mut hasher);
    Some(hasher.finish())
}

fn is_staging_directory(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with('.'))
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

#[cfg(test)]
mod app_event_delivery_tests {
    use super::*;
    use futures_util::FutureExt;
    use tokio::io::BufReader;
    use tokio::net::UnixListener;
    use zem_addon_protocol::framing::{read_message, write_message};
    use zem_addon_protocol::JsonMessage;

    struct TestSocket(PathBuf);

    impl TestSocket {
        fn bind() -> (Self, UnixListener) {
            let path = std::env::temp_dir().join(format!("{}.sock", uuid::Uuid::new_v4()));
            let listener = UnixListener::bind(&path).expect("bind unique test socket");
            (Self(path), listener)
        }

        fn client(&self) -> JsonClient {
            JsonClient::new(self.0.to_string_lossy().into_owned())
        }
    }

    impl Drop for TestSocket {
        fn drop(&mut self) {
            // Only the UUID-named socket created by this test is removed.
            let _ = std::fs::remove_file(&self.0);
        }
    }

    fn entry(socket: &TestSocket) -> Arc<AddonEntry> {
        let manifest: AddonManifest =
            toml::from_str("id = 'com.example.events'\nname = 'events'\nversion = '1.0.0'\n")
                .unwrap();
        Arc::new(AddonEntry {
            app_events: Some(AppEventQueue::new(manifest.id.clone(), socket.client())),
            manifest,
            dir: PathBuf::new(),
            fingerprint: None,
            child: Mutex::new(None),
            client: socket.client(),
            input_client: socket.client(),
        })
    }

    fn event(name: &str, deadline: tokio::time::Instant) -> QueuedAppEvent {
        QueuedAppEvent {
            event_type: name.into(),
            payload: serde_json::json!({ "name": name }),
            deadline,
        }
    }

    async fn within<T>(future: impl std::future::Future<Output = T>) -> T {
        tokio::time::timeout(std::time::Duration::from_secs(2), future)
            .await
            .expect("event test exceeded deadline")
    }

    #[tokio::test]
    async fn bounded_queue_and_nonblocking_fire_preserve_synchronous_tap() {
        let (socket, _listener) = TestSocket::bind();
        let entry = entry(&socket);
        let (tap, mut observations) = tokio::sync::broadcast::channel(128);
        let manager = AddonManager::with_event_tap(tap);
        manager
            .state()
            .addons
            .insert("events".into(), entry.clone());
        // This current-thread test never yields: the worker cannot consume yet.
        for index in 0..=APP_EVENT_QUEUE_CAPACITY {
            assert!(manager
                .fire_app_event("observed", &serde_json::json!({ "index": index }))
                .now_or_never()
                .is_some());
            let observed = observations.try_recv().expect("tap must be synchronous");
            assert_eq!(observed.event_type, "observed");
            assert_eq!(
                serde_json::from_str::<serde_json::Value>(&observed.payload).unwrap()["index"],
                index
            );
        }
        let queue = entry.app_events.as_ref().unwrap();
        assert_eq!(queue.sender.capacity(), 0);
        assert!(matches!(
            queue.sender.try_send(event(
                "overflow",
                tokio::time::Instant::now() + APP_EVENT_DEADLINE
            )),
            Err(tokio::sync::mpsc::error::TrySendError::Full(_))
        ));
        assert!(!queue.worker.is_finished());
    }

    #[tokio::test]
    async fn coded_handler_failure_is_observed_without_stopping_fifo_delivery() {
        let (socket, listener) = TestSocket::bind();
        let queue = AppEventQueue::new("events".into(), socket.client());
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            for name in ["fails", "succeeds"] {
                let request = read_message(&mut reader).await.unwrap().unwrap();
                assert_eq!(request.method.as_deref(), Some("on_app_event"));
                assert_eq!(request.params.as_ref().unwrap()["event_type"], name);
                let response = if name == "fails" {
                    JsonMessage::error(request.id, AddonError::internal("handler failed"))
                } else {
                    JsonMessage::response(request.id, serde_json::Value::Null)
                };
                write_message(&mut writer, &response).await.unwrap();
            }
        });
        for name in ["fails", "succeeds"] {
            queue
                .sender
                .try_send(event(
                    name,
                    tokio::time::Instant::now() + APP_EVENT_DEADLINE,
                ))
                .unwrap();
        }
        within(server).await.unwrap();
        assert!(!queue.sender.is_closed());
    }

    #[tokio::test]
    async fn uncertain_transport_failure_stops_worker_and_discards_queue() {
        let (socket, listener) = TestSocket::bind();
        let queue = AppEventQueue::new("events".into(), socket.client());
        for name in ["first", "must_not_retry"] {
            queue
                .sender
                .try_send(event(
                    name,
                    tokio::time::Instant::now() + APP_EVENT_DEADLINE,
                ))
                .unwrap();
        }
        let (stream, _) = within(listener.accept()).await.unwrap();
        let mut reader = BufReader::new(stream);
        let request = within(read_message(&mut reader)).await.unwrap().unwrap();
        assert_eq!(request.params.unwrap()["event_type"], "first");
        drop(reader); // Execution may have happened, but no response is returned.
        within(queue.sender.closed()).await;
        assert!(queue.worker.is_finished());
        assert!(queue
            .sender
            .try_send(event(
                "later",
                tokio::time::Instant::now() + APP_EVENT_DEADLINE
            ))
            .is_err());
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(50), listener.accept())
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn in_flight_deadline_stops_worker_and_closes_connection() {
        let (socket, listener) = TestSocket::bind();
        let queue = AppEventQueue::new("events".into(), socket.client());
        queue
            .sender
            .try_send(event(
                "stalls",
                tokio::time::Instant::now() + std::time::Duration::from_millis(200),
            ))
            .unwrap();
        queue
            .sender
            .try_send(event(
                "discarded",
                tokio::time::Instant::now() + APP_EVENT_DEADLINE,
            ))
            .unwrap();
        let (stream, _) = within(listener.accept()).await.unwrap();
        let mut reader = BufReader::new(stream);
        assert!(within(read_message(&mut reader)).await.unwrap().is_some());
        within(queue.sender.closed()).await;
        assert!(queue.worker.is_finished());
        assert!(within(read_message(&mut reader)).await.unwrap().is_none());
        assert!(queue
            .sender
            .try_send(event(
                "later",
                tokio::time::Instant::now() + APP_EVENT_DEADLINE
            ))
            .is_err());
    }

    #[tokio::test]
    async fn expired_queued_event_is_dropped_before_rpc() {
        let (socket, listener) = TestSocket::bind();
        let queue = AppEventQueue::new("events".into(), socket.client());
        queue
            .sender
            .try_send(event("expired", tokio::time::Instant::now()))
            .unwrap();
        queue
            .sender
            .try_send(event(
                "fresh",
                tokio::time::Instant::now() + APP_EVENT_DEADLINE,
            ))
            .unwrap();
        let (stream, _) = within(listener.accept()).await.unwrap();
        let (reader, mut writer) = stream.into_split();
        let mut reader = BufReader::new(reader);
        let request = within(read_message(&mut reader)).await.unwrap().unwrap();
        assert_eq!(request.params.unwrap()["event_type"], "fresh");
        write_message(
            &mut writer,
            &JsonMessage::response(request.id, serde_json::Value::Null),
        )
        .await
        .unwrap();
        assert!(!queue.sender.is_closed());
    }

    #[tokio::test]
    async fn unload_and_replacement_do_not_cross_event_generations() {
        let (old_socket, old_listener) = TestSocket::bind();
        let (new_socket, new_listener) = TestSocket::bind();
        assert_ne!(old_socket.0, new_socket.0);
        let old_entry = entry(&old_socket);
        let manager = AddonManager::empty();
        manager
            .state()
            .addons
            .insert("events".into(), old_entry.clone());
        manager
            .fire_app_event("old_in_flight", &serde_json::Value::Null)
            .await;
        let (stream, _) = within(old_listener.accept()).await.unwrap();
        let mut old_reader = BufReader::new(stream);
        let old_request = within(read_message(&mut old_reader))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(old_request.params.unwrap()["event_type"], "old_in_flight");
        manager
            .fire_app_event("old_queued", &serde_json::Value::Null)
            .await;
        within(manager.hot_unload_addon("com.example.events"))
            .await
            .unwrap();
        within(old_entry.app_events.as_ref().unwrap().sender.closed()).await;
        assert!(within(read_message(&mut old_reader))
            .await
            .unwrap()
            .is_none());
        // Simulate the catalog commit of reload, without starting an addon binary.
        let replacement = entry(&new_socket);
        manager
            .state()
            .addons
            .insert("events".into(), replacement.clone());
        old_entry.enqueue_app_event("stale_reference", &serde_json::Value::Null);
        manager
            .fire_app_event("new_generation", &serde_json::Value::Null)
            .await;
        let (stream, _) = within(new_listener.accept()).await.unwrap();
        let (reader, mut writer) = stream.into_split();
        let mut reader = BufReader::new(reader);
        let request = within(read_message(&mut reader)).await.unwrap().unwrap();
        assert_eq!(request.params.unwrap()["event_type"], "new_generation");
        write_message(
            &mut writer,
            &JsonMessage::response(request.id, serde_json::Value::Null),
        )
        .await
        .unwrap();
        assert!(tokio::time::timeout(
            std::time::Duration::from_millis(50),
            read_message(&mut reader)
        )
        .await
        .is_err());
        within(manager.hot_unload_addon("events")).await.unwrap();
    }
}

#[cfg(test)]
mod hot_reload_tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn test_manifest_toml(id: &str, pane: &str) -> String {
        format!(
            r#"
id = "{id}"
name = "test-addon"
version = "1.0.0"

[[pane]]
name = "{pane}"
icon = "nerd:test"
"#
        )
    }

    fn insert_fake_addon(manager: &AddonManager, id: &str, pane: &str, dir: PathBuf) {
        let manifest: AddonManifest = toml::from_str(&test_manifest_toml(id, pane)).unwrap();
        let short_key = manifest.short_key().to_string();
        let entry = Arc::new(AddonEntry {
            manifest,
            dir,
            fingerprint: None,
            child: tokio::sync::Mutex::new(None),
            client: JsonClient::new("/nonexistent.sock".to_string()),
            input_client: JsonClient::new("/nonexistent.sock".to_string()),
            app_events: None,
        });
        let pane_id = format!("{}:{}", id, pane);
        let mut state = manager.state();
        state.pane_map.insert(pane_id.clone(), short_key.clone());
        state.pane_icons.insert(pane_id, "nerd:test".to_string());
        state.addons.insert(short_key, entry);
    }

    fn manager_with_addon(id: &str, pane: &str) -> AddonManager {
        let manager = AddonManager::empty();
        insert_fake_addon(&manager, id, pane, PathBuf::from("/nonexistent-addon-dir"));
        manager
    }

    fn reload_manager(root: &Path) -> AddonManager {
        AddonManager::new(
            HashMap::new(),
            HashMap::new(),
            HashMap::new(),
            root.to_path_buf(),
            "unix:///nonexistent".to_string(),
            "info".to_string(),
        )
    }

    #[tokio::test]
    async fn hot_unload_removes_entry_and_pane_catalog() {
        let manager = manager_with_addon("com.example.cool", "coolpane");
        assert!(manager.has_pane_id("com.example.cool:coolpane"));

        manager
            .hot_unload_addon("com.example.cool")
            .await
            .expect("unload should succeed");

        assert!(!manager.has_pane_id("com.example.cool:coolpane"));
        assert!(manager
            .default_pane_icon("com.example.cool:coolpane")
            .is_none());
        assert!(manager.entries().is_empty());

        // A second unload reports the addon is not loaded.
        assert!(manager.hot_unload_addon("com.example.cool").await.is_err());
    }

    #[tokio::test]
    async fn hot_load_missing_addon_is_an_error() {
        let dir = std::env::temp_dir().join(format!("zem-test-missing-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let manager = AddonManager::new(
            HashMap::new(),
            HashMap::new(),
            HashMap::new(),
            dir,
            "unix:///nonexistent".to_string(),
            "info".to_string(),
        );

        let error = manager
            .hot_load_installed_addon("com.example.nope")
            .await
            .unwrap_err();
        assert!(error.to_string().contains("not found"), "got: {error}");
    }

    #[tokio::test]
    async fn hot_load_locates_dir_by_manifest_id_and_reports_failed_start() {
        let dir = std::env::temp_dir().join(format!("zem-test-locate-{}", std::process::id()));
        // Directory name deliberately differs from the manifest name, as with
        // GitHub installs that name the directory after the release asset.
        let addon_dir = dir.join("some-asset-name");
        std::fs::create_dir_all(&addon_dir).unwrap();
        std::fs::write(
            addon_dir.join("manifest.toml"),
            test_manifest_toml("com.example.cool", "coolpane"),
        )
        .unwrap();
        let manager = AddonManager::new(
            HashMap::new(),
            HashMap::new(),
            HashMap::new(),
            dir,
            "unix:///nonexistent".to_string(),
            "info".to_string(),
        );

        // The dir is found by manifest id; the missing executable makes the
        // start fail gracefully without touching the catalog.
        let error = manager
            .hot_load_installed_addon("com.example.cool")
            .await
            .unwrap_err();
        assert!(
            error.to_string().contains("failed to start"),
            "got: {error}"
        );
        assert!(!manager.has_pane_id("com.example.cool:coolpane"));
    }

    #[tokio::test]
    async fn reload_unloads_addon_whose_directory_disappeared() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-removed-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let manager = reload_manager(&root);
        insert_fake_addon(&manager, "com.example.gone", "gonepane", root.join("gone"));

        let report = manager.reload_all(false).await.unwrap();

        assert_eq!(report.removed, vec!["com.example.gone"]);
        assert!(report.reloaded.is_empty());
        assert!(report.added.is_empty());
        assert!(report.failed.is_empty());
        assert!(manager.entries().is_empty());
        assert!(!manager.has_pane_id("com.example.gone:gonepane"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn reload_keeps_running_addon_when_its_manifest_is_broken() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-broken-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let addon_dir = root.join("broken");
        std::fs::create_dir_all(&addon_dir).unwrap();
        let manager = reload_manager(&root);
        insert_fake_addon(
            &manager,
            "com.example.broken",
            "brokenpane",
            addon_dir.clone(),
        );

        let report = manager.reload_all(false).await.unwrap();

        assert!(report.reloaded.is_empty());
        assert!(report.added.is_empty());
        assert!(report.removed.is_empty());
        assert_eq!(report.failed.len(), 1);
        assert_eq!(report.failed[0].path, addon_dir.display().to_string());
        // The working version keeps serving; only the disk copy is broken.
        assert!(manager.has_pane_id("com.example.broken:brokenpane"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn reload_reports_new_directory_that_cannot_start() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-added-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let addon_dir = root.join("new-addon");
        std::fs::create_dir_all(&addon_dir).unwrap();
        std::fs::write(
            addon_dir.join("manifest.toml"),
            test_manifest_toml("com.example.new", "newpane"),
        )
        .unwrap();
        let manager = reload_manager(&root);

        let report = manager.reload_all(false).await.unwrap();

        assert!(report.reloaded.is_empty());
        assert!(report.added.is_empty());
        assert_eq!(report.failed.len(), 1);
        assert!(
            report.failed[0].error.contains("failed to start"),
            "got: {}",
            report.failed[0].error
        );
        assert!(manager.entries().is_empty());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn reload_rejects_manifest_only_manager() {
        let manager = AddonManager::empty();
        assert!(manager.reload_all(false).await.is_err());
    }

    #[tokio::test]
    async fn reload_keeps_addon_when_its_directory_was_renamed() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-renamed-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let new_dir = root.join("new-name");
        std::fs::create_dir_all(&new_dir).unwrap();
        std::fs::write(
            new_dir.join("manifest.toml"),
            test_manifest_toml("com.example.moved", "movedpane"),
        )
        .unwrap();
        let manager = reload_manager(&root);
        insert_fake_addon(
            &manager,
            "com.example.moved",
            "movedpane",
            root.join("old-name"),
        );

        let report = manager.reload_all(false).await.unwrap();

        // The renamed directory claims the same id but cannot start (no
        // executable); the running copy must survive so the addon is not lost.
        assert!(report.removed.is_empty());
        assert_eq!(report.failed.len(), 1);
        assert!(manager.has_pane_id("com.example.moved:movedpane"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn reload_unloads_addon_when_its_directory_holds_another_addon() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-replaced-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dir = root.join("slot");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("manifest.toml"),
            test_manifest_toml("com.example.replacement", "replacementpane"),
        )
        .unwrap();
        let manager = reload_manager(&root);
        insert_fake_addon(&manager, "com.example.old", "oldpane", dir.clone());

        let report = manager.reload_all(false).await.unwrap();

        assert_eq!(report.removed, vec!["com.example.old"]);
        assert!(report.failed.len() == 1); // replacement has no executable
        assert!(manager.entries().is_empty());
        assert!(!manager.has_pane_id("com.example.old:oldpane"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn fingerprint_tracks_file_changes() {
        let root =
            std::env::temp_dir().join(format!("zem-test-fingerprint-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(
            root.join("manifest.toml"),
            test_manifest_toml("com.example.fp", "fppane"),
        )
        .unwrap();
        std::fs::write(root.join("addon"), b"v1").unwrap();
        let manifest = AddonManifest::load(&root).unwrap();

        let first = addon_fingerprint(&root, &manifest).unwrap();
        assert_eq!(first, addon_fingerprint(&root, &manifest).unwrap());

        std::fs::write(root.join("addon"), b"v2").unwrap();
        assert_ne!(first, addon_fingerprint(&root, &manifest).unwrap());

        std::fs::write(root.join("addon"), b"v1").unwrap();
        assert_eq!(first, addon_fingerprint(&root, &manifest).unwrap());

        let _ = std::fs::remove_dir_all(&root);
    }

    /// An addon binary the loader accepts: it only has to create the socket
    /// file the host waits for before considering the addon started.
    fn write_startable_addon(dir: &Path, id: &str, pane: &str) {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join("manifest.toml"), test_manifest_toml(id, pane)).unwrap();
        let binary = dir.join("addon");
        std::fs::write(&binary, "#!/bin/sh\n: > \"$ADDON_SOCKET\"\nsleep 30\n").unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// An addon reload considers unchanged: same directory, matching
    /// fingerprint and a live child process.
    fn insert_running_addon(manager: &AddonManager, id: &str, pane: &str, dir: &Path) {
        let manifest = AddonManifest::load(dir).unwrap();
        let short_key = manifest.short_key().to_string();
        let child = tokio::process::Command::new("sleep")
            .arg("30")
            // Addons run in their own process group, which is what the reload
            // path signals when it replaces one.
            .process_group(0)
            .spawn()
            .unwrap();
        let entry = Arc::new(AddonEntry {
            fingerprint: addon_fingerprint(dir, &manifest),
            manifest,
            dir: dir.to_path_buf(),
            child: tokio::sync::Mutex::new(Some(child)),
            client: JsonClient::new("/nonexistent.sock".to_string()),
            input_client: JsonClient::new("/nonexistent.sock".to_string()),
            app_events: None,
        });
        let pane_id = format!("{}:{}", id, pane);
        let mut state = manager.state();
        state.pane_map.insert(pane_id.clone(), short_key.clone());
        state.pane_icons.insert(pane_id, "nerd:test".to_string());
        state.addons.insert(short_key, entry);
    }

    #[tokio::test]
    async fn reload_leaves_unchanged_addon_running() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-unchanged-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let addon_dir = root.join("same");
        write_startable_addon(&addon_dir, "com.example.same", "samepane");
        let manager = reload_manager(&root);
        insert_running_addon(&manager, "com.example.same", "samepane", &addon_dir);

        let report = manager.reload_all(false).await.unwrap();

        assert_eq!(report.unchanged, vec!["com.example.same"]);
        assert!(report.reloaded.is_empty());
        assert!(report.failed.is_empty());

        manager.hot_unload_addon("com.example.same").await.unwrap();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn runtime_cleanup_removes_dead_instance_but_keeps_live_instance() {
        let dead = std::process::Command::new("true").spawn().unwrap();
        let dead_pid = dead.id();
        let mut dead = dead;
        dead.wait().unwrap();

        let live_dir = get_runtime_dir();
        std::fs::create_dir_all(&live_dir).unwrap();
        let live_socket = live_dir.join("live-check.sock");
        std::fs::write(&live_socket, b"live").unwrap();

        let stale_dir = std::env::temp_dir().join(format!("zem-{dead_pid}"));
        std::fs::create_dir_all(&stale_dir).unwrap();
        std::fs::write(stale_dir.join("stale.sock"), b"stale").unwrap();

        cleanup_stale_runtime_dirs();

        assert!(
            !stale_dir.exists(),
            "dead instance directory should be removed"
        );
        assert!(
            live_dir.exists(),
            "live instance directory must be preserved"
        );
        assert!(
            live_socket.exists(),
            "live instance socket must be preserved"
        );

        let _ = std::fs::remove_file(&live_socket);
    }

    #[tokio::test]
    async fn addon_sockets_are_created_in_instance_runtime_dir() {
        let root =
            std::env::temp_dir().join(format!("zem-test-instance-dir-{}", uuid::Uuid::new_v4()));
        let addon_dir = root.join("addon");
        std::fs::create_dir_all(&addon_dir).unwrap();
        std::fs::write(
            addon_dir.join("manifest.toml"),
            test_manifest_toml("com.example.instance", "instancepane"),
        )
        .unwrap();
        let recorded = root.join("recorded-socket-path");
        let binary = addon_dir.join("addon");
        std::fs::write(
            &binary,
            format!(
                "#!/bin/sh\necho \"$ADDON_SOCKET\" > \"{}\"\n: > \"$ADDON_SOCKET\"\nsleep 30\n",
                recorded.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
        let manager = reload_manager(&root);

        let report = manager.reload_all(false).await.unwrap();
        assert!(report.failed.is_empty(), "got: {:?}", report.failed);
        assert_eq!(report.added, vec!["com.example.instance"]);

        let socket_path = std::fs::read_to_string(&recorded).unwrap();
        let socket_path = PathBuf::from(socket_path.trim());
        assert_eq!(
            socket_path.parent(),
            Some(get_runtime_dir().as_path()),
            "addon socket must be inside the server's per-process runtime dir"
        );
        assert!(socket_path.exists());

        manager.shutdown().await;
        let _ = std::fs::remove_file(&socket_path);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn reload_force_restarts_unchanged_addon() {
        let root =
            std::env::temp_dir().join(format!("zem-test-reload-force-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let addon_dir = root.join("forced");
        write_startable_addon(&addon_dir, "com.example.forced", "forcedpane");
        let manager = reload_manager(&root);
        insert_running_addon(&manager, "com.example.forced", "forcedpane", &addon_dir);

        let report = manager.reload_all(true).await.unwrap();

        assert_eq!(report.reloaded, vec!["com.example.forced"]);
        assert!(report.unchanged.is_empty());
        assert!(report.failed.is_empty());

        manager
            .hot_unload_addon("com.example.forced")
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&root);
    }
}
