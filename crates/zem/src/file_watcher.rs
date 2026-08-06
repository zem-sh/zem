use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tokio::sync::{broadcast, mpsc, Notify, RwLock};

use crate::addon_manager::AddonManager;
use crate::api::helpers::build_event;
use crate::types::Event;

/// Directory components (by name) that are never worth reacting to: tool
/// caches, dependency trees, build output. Note: `.git` is deliberately NOT in
/// this list — git metadata changes (commits, stashes, branch switches) must
/// still trigger a refresh; the noisy parts of `.git` are filtered separately
/// in [`is_git_state_change`].
const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    "target",
    ".next",
    ".cache",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".tox",
    ".nox",
];

/// How long the watcher must be quiet before `file_changed` fires. During
/// sustained writes (builds, installs) the timer keeps resetting, so a write
/// storm produces a single event instead of one per burst.
const DEBOUNCE: Duration = Duration::from_millis(300);

/// Git metadata paths that signal a repository state change worth reacting to:
/// branch/stash ref moves, HEAD switches, reflogs, and packed refs. Everything
/// else under `.git` (object database, index, config, hooks) is noise — notably
/// `.git/index` is rewritten by `git status` itself, so reacting to it would
/// cause an endless self-triggering loop.
fn is_git_state_change(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    const SIGNAL_FILES: &[&str] = &[
        "HEAD",
        "packed-refs",
        "FETCH_HEAD",
        "ORIG_HEAD",
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
    ];
    if SIGNAL_FILES.contains(&name) {
        return true;
    }
    let p = path.to_string_lossy();
    p.contains("/.git/refs/")
        || p.contains("/.git/logs/")
        || p.ends_with("/.git/refs")
        || p.ends_with("/.git/logs")
}

fn is_ignored_path(path: &Path, cwd: &Path) -> bool {
    let rel = path.strip_prefix(cwd).unwrap_or(path);
    rel.components().any(|c| {
        let name = c.as_os_str().to_string_lossy();
        IGNORED_DIRS.iter().any(|ign| name == *ign)
    })
}

/// Whether a path is worth reacting to: normal files unless under an ignored
/// directory, plus high-signal git metadata changes (commits/stashes/branch
/// switches). Git noise (`objects`, `index`, `config`, …) is filtered out.
fn is_relevant_path(path: &Path, cwd: &Path) -> bool {
    let rel = path.strip_prefix(cwd).unwrap_or(path);
    let under_git = rel.components().any(|c| c.as_os_str() == ".git");
    if under_git {
        is_git_state_change(path)
    } else {
        !is_ignored_path(path, cwd)
    }
}

/// Per-directory file system watcher shared across the workspaces subscribed
/// to it. Fires a `file_changed` event (to WebSocket clients and addons) for
/// every subscribed workspace when files change in a watched directory.
///
/// Watching is tied to WebSocket presence: it starts when the first user
/// connects to a workspace and stops when the last user disconnects. Multiple
/// workspaces watching the same directory share a single OS-level watcher.
#[derive(Clone)]
pub struct FileWatcher {
    /// Keyed by the canonicalized directory path being watched.
    watches: Arc<RwLock<HashMap<PathBuf, WatchState>>>,
    event_tx: broadcast::Sender<Event>,
    addon_manager: Arc<AddonManager>,
}

#[derive(Clone, Debug)]
struct WatchState {
    /// Workspaces currently subscribed to this directory.
    workspaces: HashSet<i32>,
    cancel: Arc<Notify>,
    /// Set when the watcher has been asked to stop. A cancelled entry is never
    /// reused: a new subscriber must create a fresh watcher instead.
    cancelled: Arc<AtomicBool>,
}

impl FileWatcher {
    pub fn new(event_tx: broadcast::Sender<Event>, addon_manager: Arc<AddonManager>) -> Self {
        Self {
            watches: Arc::new(RwLock::new(HashMap::new())),
            event_tx,
            addon_manager,
        }
    }

    /// Subscribe `workspace_id` to watch `cwd`. Directories are keyed by their
    /// canonical path, so workspaces watching the same directory share a
    /// single OS-level watcher. If the workspace was watching a different
    /// directory it is moved (call [`Self::update_cwd`] to do this explicitly).
    pub async fn ensure_watching(&self, workspace_id: i32, cwd: &str) {
        let canonical = match std::fs::canonicalize(cwd) {
            Ok(p) => p,
            Err(e) => {
                tracing::warn!("Cannot canonicalize file watch path {}: {}", cwd, e);
                return;
            }
        };

        let mut watches = self.watches.write().await;

        // A live watcher for this directory already exists — just subscribe.
        if let Some(state) = watches.get_mut(&canonical) {
            if !state.cancelled.load(Ordering::SeqCst) {
                state.workspaces.insert(workspace_id);
                return;
            }
            // The existing watcher was asked to stop (and its OS watcher is
            // about to die); drop the stale entry and create a fresh watcher
            // below so the new subscriber isn't left bound to a dead watcher.
            watches.remove(&canonical);
        }

        let cancel = Arc::new(Notify::new());
        let (tx, mut rx) = mpsc::unbounded_channel::<()>();

        let canonical_cb = canonical.clone();
        let mut watcher = match RecommendedWatcher::new(
            move |res: Result<notify::Event, notify::Error>| {
                if let Ok(event) = res {
                    if matches!(
                        event.kind,
                        EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)
                    ) && event
                        .paths
                        .iter()
                        .any(|p| is_relevant_path(p, &canonical_cb))
                    {
                        let _ = tx.send(());
                    }
                }
            },
            Config::default(),
        ) {
            Ok(w) => w,
            Err(e) => {
                tracing::warn!("Failed to create file watcher for {}: {}", cwd, e);
                return;
            }
        };

        if let Err(e) = watcher.watch(&canonical, RecursiveMode::Recursive) {
            tracing::warn!("Failed to watch {}: {}", canonical.display(), e);
            return;
        }

        watches.insert(
            canonical.clone(),
            WatchState {
                workspaces: HashSet::from([workspace_id]),
                cancel: cancel.clone(),
                cancelled: Arc::new(AtomicBool::new(false)),
            },
        );
        // Drop the lock before spawning the task so the task can acquire it later.
        drop(watches);

        let event_tx = self.event_tx.clone();
        let addon_manager = self.addon_manager.clone();
        let watches = self.watches.clone();
        let key = canonical.clone();
        let cwd_str = canonical.to_string_lossy().to_string();

        tokio::spawn(async move {
            // Keep the watcher alive for the lifetime of this task.
            let _watcher = watcher;

            'outer: loop {
                tokio::select! {
                    _ = cancel.notified() => break,
                    Some(()) = rx.recv() => {
                        // Quiet-period debounce: keep waiting while events keep
                        // arriving; fire only once the directory has been quiet
                        // for DEBOUNCE, so sustained writes coalesce into one event.
                        loop {
                            tokio::select! {
                                _ = cancel.notified() => break 'outer,
                                Some(()) = rx.recv() => {}
                                _ = tokio::time::sleep(DEBOUNCE) => {
                                    fire(&watches, &event_tx, &addon_manager, &key, &cwd_str).await;
                                    // Drop events that arrived while firing so we
                                    // don't immediately start a new debounce cycle.
                                    while rx.try_recv().is_ok() {}
                                    break;
                                }
                                else => break 'outer,
                            }
                        }
                    }
                    else => break,
                }
            }

            // Clean up the watch entry — but only if it's still ours and no
            // other workspace subscribed in the meantime.
            let mut watches = watches.write().await;
            if let Some(state) = watches.get(&key) {
                if Arc::ptr_eq(&state.cancel, &cancel) && state.workspaces.is_empty() {
                    watches.remove(&key);
                }
            }
        });

        tracing::info!(
            "Started file watcher for {} (workspace {})",
            canonical.display(),
            workspace_id
        );
    }

    /// Unsubscribe `workspace_id` from whatever it is watching. Watchers whose
    /// last subscriber leaves are stopped. If no watcher exists this is a no-op.
    pub async fn stop_watching(&self, workspace_id: i32) {
        let mut watches = self.watches.write().await;
        let mut emptied: Vec<PathBuf> = Vec::new();
        for (key, state) in watches.iter_mut() {
            if state.workspaces.remove(&workspace_id) && state.workspaces.is_empty() {
                state.cancelled.store(true, Ordering::SeqCst);
                emptied.push(key.clone());
            }
        }
        for key in emptied {
            if let Some(state) = watches.get(&key) {
                state.cancel.notify_one();
                tracing::info!("Stopped file watcher for {}", key.display());
            }
        }
    }

    /// Move `workspace_id` to watch `cwd`, unsubscribing it from any directory
    /// it was previously watching.
    pub async fn update_cwd(&self, workspace_id: i32, cwd: &str) {
        self.stop_watching(workspace_id).await;
        self.ensure_watching(workspace_id, cwd).await;
    }
}

/// Fire `file_changed` for every workspace currently subscribed to `key`.
async fn fire(
    watches: &Arc<RwLock<HashMap<PathBuf, WatchState>>>,
    event_tx: &broadcast::Sender<Event>,
    addon_manager: &Arc<AddonManager>,
    key: &PathBuf,
    cwd: &str,
) {
    let workspaces: Vec<i32> = {
        let watches = watches.read().await;
        watches
            .get(key)
            .map(|s| s.workspaces.iter().cloned().collect())
            .unwrap_or_default()
    };
    if workspaces.is_empty() {
        return;
    }
    for ws_id in workspaces {
        let payload = serde_json::json!({
            "workspace_id": ws_id,
            "cwd": cwd,
        });
        let _ = event_tx.send(build_event("file_changed", &payload, Some(ws_id)));
        addon_manager.fire_app_event("file_changed", &payload).await;
    }
}
