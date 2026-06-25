use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use anyhow::{Context, Result};
use tracing_subscriber::EnvFilter;

use crate::addon_manager::AddonManager;
use crate::db;
use crate::db::open_database;
use crate::grpc;
use crate::grpc::addon_db::AddonDbServiceImpl;

use super::{
    get_admin_socket_path, get_home_dir, get_log_file, get_pid_file, is_process_running,
    read_pid_file, write_pid_file, write_server_info,
};

pub(crate) fn daemonize(foreground: bool) -> Result<()> {
    let pid_file = get_pid_file();
    if pid_file.exists() {
        let pid = read_pid_file()?;
        if is_process_running(pid) {
            anyhow::bail!(
                "Server is already running (PID: {}). Use 'maal-server stop' to stop it first.",
                pid
            );
        }
        let _ = fs::remove_file(&pid_file);
    }

    let home = get_home_dir();
    fs::create_dir_all(&home).context("failed to create .maal directory")?;

    if !foreground {
        let log_path = get_log_file();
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
            .pid_file(get_pid_file())
            .chown_pid_file(true);

        match daemonize.start() {
            Ok(_) => {
                if std::process::id() == my_pid {
                    println!(
                        "Server started in background (log: {})",
                        get_log_file().display()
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

fn get_addon_dir(addons_dir: Option<&str>) -> PathBuf {
    addons_dir
        .map(PathBuf::from)
        .unwrap_or_else(|| get_home_dir().join("addon"))
}

pub(crate) async fn handle_start(
    host: &str,
    port: u16,
    database_path: Option<&str>,
    addons_dir: Option<&str>,
    _foreground: bool,
) -> Result<()> {
    let pid_file = get_pid_file();
    let admin_socket = get_admin_socket_path();
    write_pid_file(std::process::id())?;
    write_server_info(port)?;

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    tracing::info!("Starting maal-server");

    let database = open_database(database_path).await?;

    let db = Arc::new(tokio::sync::Mutex::new(database));

    // Generate HMAC secret for addon tokens
    let secret = crate::addon_manager::token::TokenManager::generate_secret();

    // Start internal AddonDb service on Unix socket BEFORE spawning addons
    let internal_socket = "/tmp/maal-internal.sock";
    let _ = fs::remove_file(internal_socket);

    let addon_db_service = AddonDbServiceImpl::new(db.clone(), &secret);
    let addon_db_handle = {
        let internal_socket = internal_socket.to_string();
        tokio::spawn(async move {
            if let Err(e) = grpc::serve_addon_db(addon_db_service, &internal_socket).await {
                tracing::error!("AddonDb socket error: {}", e);
            }
        })
    };

    // Give the socket a moment to be ready
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // Load addons from directory
    let addon_dir = get_addon_dir(addons_dir);
    tracing::info!("Loading addons from {}", addon_dir.display());

    let db_endpoint = format!("unix:///tmp/maal-internal.sock");

    let addon_manager = AddonManager::load_all(&addon_dir, &db_endpoint, &secret)
        .await
        .context("failed to load addons")?;

    let addon_manager = Arc::new(addon_manager);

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

    grpc::serve(db, addon_manager, &addr)
        .await
        .map_err(|e| anyhow::anyhow!(e))?;

    admin_handle.abort();
    addon_db_handle.abort();
    let _ = fs::remove_file(&admin_socket);
    let _ = fs::remove_file(internal_socket);
    let _ = fs::remove_file(&pid_file);

    // Force exit — addon runtimes and blocking threads may prevent clean shutdown.
    std::process::exit(0);
}
