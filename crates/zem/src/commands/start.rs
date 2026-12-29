use std::fs;
use std::path::Path;
use std::sync::Arc;

use anyhow::{Context, Result};
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::reload::Layer as ReloadLayer;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::EnvFilter;

use crate::addon_manager::AddonManager;
use crate::api;
use crate::api::addon_db::{self, AddonDbServiceImpl};
use crate::api::context::{LogRecord, PresenceRegistry, MAX_CONCURRENT_TASKS};
use crate::api::log_layer::BroadcastLayer;
use crate::api::AppContext;
use crate::constant::paths::{
    get_admin_socket_path, get_log_file, get_pid_file, get_runtime_dir, DATABASE_FILE,
};
use crate::db::open_database;
use crate::registry::Registry;
use crate::task_runner::TaskRunner;
use crate::types::UserRole;

use super::{is_process_running, read_pid_file, write_pid_file, write_server_info};

pub(crate) fn daemonize(
    foreground: bool,
    force: bool,
    data_dir: &Path,
    host: &str,
    port: u16,
) -> Result<()> {
    let pid_file = get_pid_file(data_dir);
    if pid_file.exists() {
        if let Ok(pid) = read_pid_file(data_dir) {
            if is_process_running(pid) {
                if force {
                    eprintln!("Killing existing server process (PID: {})", pid);
                    unsafe { libc::kill(pid as i32, libc::SIGTERM) };
                    // Wait briefly for process to exit
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    if is_process_running(pid) {
                        unsafe { libc::kill(pid as i32, libc::SIGKILL) };
                        std::thread::sleep(std::time::Duration::from_millis(200));
                    }
                } else {
                    anyhow::bail!(
                        "Server is already running (PID: {}). Use '--force' to kill it or 'zem server stop' to stop it.",
                        pid
                    );
                }
            }
            let _ = fs::remove_file(&pid_file);
        }
    }

    // Check if port is already in use
    let addr = format!("{}:{}", host, port);
    match std::net::TcpListener::bind(&addr) {
        Ok(listener) => drop(listener),
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            if !force {
                anyhow::bail!(
                    "Port {} is already in use. Another server may already be running on {}. Use '--force' to override.",
                    port,
                    addr
                );
            }
            // Find and kill the process holding the port
            if let Ok(output) = std::process::Command::new("lsof")
                .args(["-ti", &format!(":{}", port)])
                .output()
            {
                let pids = String::from_utf8_lossy(&output.stdout);
                for pid_str in pids.lines() {
                    if let Ok(pid) = pid_str.trim().parse::<i32>() {
                        eprintln!("Killing process {} on port {}", pid, port);
                        unsafe { libc::kill(pid, libc::SIGTERM) };
                    }
                }
            }
            // Wait for port to be released
            for _ in 0..20 {
                std::thread::sleep(std::time::Duration::from_millis(100));
                if std::net::TcpListener::bind(&addr).is_ok() {
                    break;
                }
            }
        }
        Err(e) => {
            anyhow::bail!("Failed to check port {}: {}", addr, e);
        }
    }

    fs::create_dir_all(data_dir).context("failed to create data directory")?;

    if !foreground {
        let log_path = get_log_file(data_dir);
        let log_file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)
            .context("failed to open log file")?;

        let my_pid = std::process::id();

        // Print before fork so it shows on terminal
        println!("Server running on {}:{}", host, port);

        let daemonize = daemonize::Daemonize::new()
            .working_directory(std::env::current_dir().context("failed to get cwd")?)
            .stdout(
                log_file
                    .try_clone()
                    .context("failed to clone log file handle")?,
            )
            .stderr(log_file);

        match daemonize.start() {
            Ok(_) => {
                if std::process::id() == my_pid {
                    std::process::exit(0);
                }
                write_pid_file(data_dir, std::process::id())?;
            }
            Err(e) => {
                anyhow::bail!("Failed to daemonize: {}", e);
            }
        }
    }

    Ok(())
}

pub(crate) async fn handle_start(data_dir: &Path, host: &str, port: u16) -> Result<()> {
    // Wait for port to become available (may still be held briefly after killing old process)
    let addr = format!("{}:{}", host, port);
    for attempt in 0..10 {
        match std::net::TcpListener::bind(&addr) {
            Ok(_) => break,
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
                if attempt < 9 {
                    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
                    continue;
                }
                anyhow::bail!("Port {} is still in use after multiple attempts.", port);
            }
            Err(e) => {
                anyhow::bail!("Failed to check port {}: {}", addr, e);
            }
        }
    }

    let pid_file = get_pid_file(data_dir);
    let admin_socket = get_admin_socket_path(data_dir);
    write_pid_file(data_dir, std::process::id())?;
    write_server_info(data_dir, host, port)?;

    let (log_tx, _) = tokio::sync::broadcast::channel::<LogRecord>(512);
    let log_buffer: crate::api::context::LogBuffer =
        std::sync::Arc::new(tokio::sync::RwLock::new(std::collections::VecDeque::new()));
    let log_layer = BroadcastLayer::new(log_tx.clone(), log_buffer.clone());

    let env_filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));

    let (reload_filter, log_level_handle) = ReloadLayer::new(env_filter);

    tracing_subscriber::registry()
        .with(reload_filter)
        .with(tracing_subscriber::fmt::layer())
        .with(log_layer)
        .init();

    tracing::info!("Starting zem-server (data dir: {})", data_dir.display());

    crate::shell_integration::write_integration_scripts(data_dir)?;

    let db_path = data_dir.join(DATABASE_FILE);
    let database = open_database(&db_path).await?;

    // On fresh start: create the owner identity. A local client needs no
    // credential at all — the loopback socket *is* the credential — so this row
    // exists to have something to name and to grant roles to, not to be typed
    // into a connect form.
    let users = database.list_users().await.unwrap_or_default();
    if users.is_empty() {
        let user = database.add_user("local", UserRole::Admin).await?;
        database.set_owner_user(&user.uuid).await?;
        tracing::info!("Created owner identity: {} (role: admin)", user.username);

        let addr = format!("{}:{}", host, port);
        // Recorded without a user field: the CLI reaches this server over
        // loopback and is recognised as the owner.
        let _ = super::connection::add_server("local", &addr, None);
        tracing::info!("Created default connection 'local' -> {}", addr);
    } else if database
        .get_setting("owner_user_uuid")
        .await
        .ok()
        .flatten()
        .is_none()
    {
        // Upgrading a server that predates the owner concept: adopt its admin.
        if let Some(owner) = database.owner_user().await? {
            database.set_owner_user(&owner.uuid).await?;
            tracing::info!("Adopted owner identity: {}", owner.username);
        }
    }

    // Pairing codes are short-lived by design; clear out the ones nobody used.
    match database.purge_expired_credentials().await {
        Ok(0) => {}
        Ok(n) => tracing::info!("Purged {n} expired credential rows"),
        Err(e) => tracing::debug!("credential purge failed: {e}"),
    }

    let db = Arc::new(database);

    // Restore the persisted log level so verbosity survives restarts.
    if let Ok(Some(level)) = db.get_setting("log_level").await {
        if let Ok(filter) = EnvFilter::try_new(&level) {
            let _ = log_level_handle.reload(filter);
        }
    }

    let current_level = log_level_handle
        .with_current(|f| f.to_string())
        .unwrap_or_else(|_| "info".to_string());

    // Shared event broadcast channel for real-time updates
    let (event_tx, _) = tokio::sync::broadcast::channel::<crate::types::Event>(256);

    // Load addons from directory
    let addon_dir = data_dir.join("addon");
    std::fs::create_dir_all(&addon_dir).context("failed to create addon directory")?;

    // Provision zem's core addon (github.com/zem-sh/base) before any addon is
    // loaded, so a fresh install has it on the first boot. Best-effort: an
    // offline server still starts without it, and the next boot retries.
    if let Err(error) = crate::bootstrap::ensure_core_addon_installed(&addon_dir, &db).await {
        tracing::warn!("core addon bootstrap failed: {error:#}");
    }

    tracing::info!("Loading addons from {}", addon_dir.display());

    // Start internal AddonDb service on a per-process Unix socket BEFORE
    // spawning addons. A fixed path would collide with any other server
    // instance sharing the same temp directory.
    let runtime_dir = get_runtime_dir();
    let _ = fs::remove_dir_all(&runtime_dir);
    fs::create_dir_all(&runtime_dir).context("failed to create runtime socket directory")?;
    let internal_socket = runtime_dir.join("internal.sock");

    let db_endpoint = format!("unix://{}", internal_socket.display());

    // Load addons first to get addon_manager
    let addon_manager = AddonManager::load_all(&addon_dir, &db_endpoint, &current_level)
        .await
        .context("failed to load addons")?;

    let addon_manager = Arc::new(addon_manager);

    // One-time repair for panes created before temp icons existed: clear
    // icons that are just the pane kind's default while a temp icon is
    // active, so the dynamic icon wins the resolved display (a genuinely
    // user-chosen icon is never touched).
    if let Err(e) = addon_manager.repair_pane_default_icons(&db).await {
        tracing::warn!("failed to repair default pane icons: {}", e);
    }

    // One-time repair for panes written before pane ids existed: qualify bare
    // pane names with the addon that provides them.
    if let Err(e) = addon_manager.repair_pane_kinds(&db).await {
        tracing::warn!("failed to qualify legacy pane kinds: {}", e);
    }

    // Initialize registry
    let registry = Arc::new(Registry::new(addon_dir));

    // Build the shared app context once, up front: the addon DB service and
    // the REST API operate on the same state. In particular the addon
    // `close_pane` RPC (a terminal pane closing itself when its shell exits)
    // runs the exact same layout engine as the HTTP layout API.
    let ctx = Arc::new(AppContext {
        db: db.clone(),
        addon_manager: addon_manager.clone(),
        registry: registry.clone(),
        task_runner: Arc::new(TaskRunner::new(event_tx.clone(), addon_manager.clone())),
        event_tx: event_tx.clone(),
        log_tx: log_tx.clone(),
        log_buffer: log_buffer.clone(),
        log_level_handle: log_level_handle.clone(),
        task_semaphore: Arc::new(tokio::sync::Semaphore::new(MAX_CONCURRENT_TASKS)),
        presence: PresenceRegistry::new(),
        layout_locks: Default::default(),
        file_watcher: crate::file_watcher::FileWatcher::new(
            event_tx.clone(),
            addon_manager.clone(),
        ),
        access: api::AccessPolicy::new(host, port),
        tailscale: Arc::new(tokio::sync::RwLock::new(
            crate::remote::TailscaleStatus::default(),
        )),
        data_dir: data_dir.to_path_buf(),
    });

    // The REST API and the internal addon service share the same origin
    // registry, so every pane-close path can tear down its listeners.
    let pane_serve = Arc::new(api::pane_serve::PaneServe::new(ctx.clone()));

    tokio::spawn(crate::task_scheduler::run(ctx.clone()));

    // Learn whether this server is already published on the tailnet. If it is,
    // its tailnet name has to be an accepted Host and Origin before the first
    // remote request can be served, so this runs before anything can connect
    // meaningfully and again on demand from `zem server remote status`.
    {
        let ctx = ctx.clone();
        tokio::spawn(async move {
            let status = crate::remote::detect().await;
            let published =
                status.connected && crate::remote::serving_port(ctx.access.bind_port()).await;
            let dns_name = status.dns_name.clone().filter(|_| published);
            *ctx.tailscale.write().await = crate::remote::TailscaleStatus {
                serve_url: dns_name.as_ref().map(|d| format!("https://{d}")),
                ..status
            };
            if let Some(dns_name) = dns_name {
                tracing::info!("remote access is published on the tailnet as {dns_name}");
                ctx.set_tailnet_published(Some(dns_name)).await;
            }
        });
    }

    // Now create addon_db_service with addon_manager
    let addon_db_service = AddonDbServiceImpl::new(
        db.clone(),
        addon_manager.clone(),
        event_tx.clone(),
        data_dir.to_path_buf(),
        log_tx.clone(),
        log_buffer.clone(),
        ctx.clone(),
        pane_serve.clone(),
    );
    let addon_db_handle = {
        let internal_socket = internal_socket.to_string_lossy().to_string();
        tokio::spawn(async move {
            if let Err(e) = addon_db::serve_addon_db(addon_db_service, &internal_socket).await {
                tracing::error!("AddonDb socket error: {}", e);
            }
        })
    };

    // Give the socket a moment to be ready
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // Fire server_started event to all addons
    addon_manager
        .fire_app_event("server_started", &serde_json::json!({}))
        .await;

    // Notify addons about the focused session's CWD so they can update statuses.
    let focused_session_id: Option<i32> = db
        .get_setting("focused_session_id")
        .await
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok());
    if let Some(session_id) = focused_session_id {
        if let Some(cwd) = crate::api::helpers::resolve_focused_tab_cwd(&db, session_id).await {
            if !cwd.is_empty() {
                addon_manager
                    .fire_app_event(
                        "cwd_changed",
                        &serde_json::json!({
                            "pane_id": 0,
                            "cwd": cwd,
                            "session_id": session_id,
                        }),
                    )
                    .await;
            }
        }
    }

    let addr = format!("{}:{}", host, port);
    tracing::info!("Starting zem-server on {}", addr);

    let serve_result = api::serve(ctx.clone(), &addr, pane_serve).await;

    // ── Cleanup (always run, even if serve errored) ────────────────────

    // Shutdown all active streams before stopping
    addon_manager.stream_manager().shutdown_all().await;

    // Fire server_stopped event to all addons
    addon_manager
        .fire_app_event("server_stopped", &serde_json::json!({}))
        .await;

    // Kill all addon child processes to prevent orphans
    addon_manager.shutdown().await;

    addon_db_handle.abort();
    let _ = fs::remove_file(&admin_socket);
    let _ = fs::remove_dir_all(&runtime_dir);
    let _ = fs::remove_file(&pid_file);

    // Propagate any serve error after cleanup
    serve_result.map_err(|e| anyhow::anyhow!(e))?;

    // Force exit — addon runtimes and blocking threads may prevent clean shutdown.
    std::process::exit(0);
}
