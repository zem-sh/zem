use std::fs;
use std::path::Path;
use std::sync::Arc;

use anyhow::{Context, Result};
use tracing_subscriber::EnvFilter;

use crate::addon_manager::AddonManager;
use crate::constant::paths::{
    get_admin_socket_path, get_log_file, get_pid_file, DATABASE_FILE,
};
use crate::db::open_database;
use crate::grpc;
use crate::grpc::addon_db::AddonDbServiceImpl;

use super::{is_process_running, read_pid_file, write_pid_file, write_server_info};

pub(crate) fn daemonize(foreground: bool, data_dir: &Path, host: &str, port: u16) -> Result<()> {
    // Check if port is already in use before doing anything
    let addr = format!("{}:{}", host, port);
    match std::net::TcpListener::bind(&addr) {
        Ok(listener) => drop(listener), // Port is available, release it
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            anyhow::bail!(
                "Port {} is already in use. Another server may already be running on {}.",
                port,
                addr
            );
        }
        Err(e) => {
            anyhow::bail!("Failed to check port {}: {}", addr, e);
        }
    }

    let pid_file = get_pid_file(data_dir);
    if pid_file.exists() {
        let pid = read_pid_file(data_dir)?;
        if is_process_running(pid) {
            anyhow::bail!(
                "Server is already running (PID: {}). Use 'maal-server stop' to stop it first.",
                pid
            );
        }
        let _ = fs::remove_file(&pid_file);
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
        let daemonize = daemonize::Daemonize::new()
            .working_directory(std::env::current_dir().context("failed to get cwd")?)
            .stdout(
                log_file
                    .try_clone()
                    .context("failed to clone log file handle")?,
            )
            .stderr(log_file)
            .pid_file(get_pid_file(data_dir))
            .chown_pid_file(true);

        match daemonize.start() {
            Ok(_) => {
                if std::process::id() == my_pid {
                    println!(
                        "Server started in background (log: {})",
                        get_log_file(data_dir).display()
                    );
                    std::process::exit(0);
                }
            }
            Err(e) => {
                anyhow::bail!("Failed to daemonize: {}", e);
            }
        }
    }

    Ok(())
}

pub(crate) async fn handle_start(data_dir: &Path, host: &str, port: u16) -> Result<()> {
    // Check if port is already in use
    let addr = format!("{}:{}", host, port);
    match std::net::TcpListener::bind(&addr) {
        Ok(_) => {} // Port is available
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            anyhow::bail!(
                "Port {} is already in use. Another server may already be running on {}.",
                port,
                addr
            );
        }
        Err(e) => {
            anyhow::bail!("Failed to check port {}: {}", addr, e);
        }
    }

    let pid_file = get_pid_file(data_dir);
    let admin_socket = get_admin_socket_path(data_dir);
    write_pid_file(data_dir, std::process::id())?;
    write_server_info(data_dir, port)?;

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    tracing::info!("Starting maal-server (data dir: {})", data_dir.display());

    crate::shell_integration::write_integration_scripts(data_dir)?;

    let db_path = data_dir.join(DATABASE_FILE);
    let database = open_database(&db_path).await?;

    let db = Arc::new(tokio::sync::Mutex::new(database));

    // Shared event broadcast channel for real-time updates
    let (event_tx, _) = tokio::sync::broadcast::channel::<maal_common::proto::Event>(256);

    // Start internal AddonDb service on Unix socket BEFORE spawning addons
    let internal_socket = std::env::temp_dir().join("maal-internal.sock");
    let _ = fs::remove_file(&internal_socket);

    let addon_db_service = AddonDbServiceImpl::new(db.clone(), event_tx.clone());
    let addon_db_handle = {
        let internal_socket = internal_socket.to_string_lossy().to_string();
        tokio::spawn(async move {
            if let Err(e) = grpc::serve_addon_db(addon_db_service, &internal_socket).await {
                tracing::error!("AddonDb socket error: {}", e);
            }
        })
    };

    // Give the socket a moment to be ready
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // Load addons from directory
    let addon_dir = data_dir.join("addon");
    tracing::info!("Loading addons from {}", addon_dir.display());

    let db_endpoint = format!("unix://{}", internal_socket.display());

    let addon_manager = AddonManager::load_all(&addon_dir, &db_endpoint)
        .await
        .context("failed to load addons")?;

    let addon_manager = Arc::new(addon_manager);

    // Fire server_started event to all addons
    addon_manager.fire_app_event("server_started", &serde_json::json!({})).await;

    let admin_db = db.clone();
    let admin_handle = {
        let admin_socket = admin_socket.clone();
        tokio::spawn(async move {
            if let Err(e) = grpc::serve_admin(admin_db, admin_socket.to_str().unwrap_or("")).await {
                tracing::error!("Admin socket error: {}", e);
            }
        })
    };

    let addr = format!("{}:{}", host, port);
    tracing::info!("Starting maal-server on {}", addr);

    grpc::serve(db, addon_manager.clone(), &addr, event_tx)
        .await
        .map_err(|e| anyhow::anyhow!(e))?;

    // Fire server_stopped event to all addons
    addon_manager.fire_app_event("server_stopped", &serde_json::json!({})).await;

    admin_handle.abort();
    addon_db_handle.abort();
    let _ = fs::remove_file(&admin_socket);
    let _ = fs::remove_file(&internal_socket);
    let _ = fs::remove_file(&pid_file);

    // Force exit — addon runtimes and blocking threads may prevent clean shutdown.
    std::process::exit(0);
}
