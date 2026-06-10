mod addon_manager;
mod addon_wasm;
mod db;
mod grpc_service;
mod migration;
mod notification_manager;
mod pty_mux;
mod snapshot_manager;
mod users;
mod workspace_addon_manager;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::Mutex;
use tracing_subscriber::EnvFilter;

use maal_common::Server;
use pty_mux::PtyMux;

#[derive(Parser)]
#[command(
    name = "maal-server",
    about = "Maal - Headless workspace management system",
    version
)]
struct Args {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Start the server
    Start {
        /// Server host
        #[arg(long, default_value = "127.0.0.1")]
        host: String,

        /// Server port
        #[arg(long, default_value_t = 50051)]
        port: u16,

        /// Local database path
        #[arg(long)]
        db_path: Option<String>,

        /// Remote database URL (libsql)
        #[arg(long)]
        remote_db_url: Option<String>,

        /// Auth token for remote database
        #[arg(long = "remote-db-token")]
        remote_db_token: Option<String>,

        /// Addons directory
        #[arg(long)]
        addons_dir: Option<String>,

        /// Run in foreground (don't daemonize)
        #[arg(long)]
        foreground: bool,

        /// Auto-save interval in seconds (0 to disable)
        #[arg(long, default_value_t = 300)]
        auto_save_interval: u64,

        /// Maximum snapshots per pane
        #[arg(long, default_value_t = 50)]
        max_snapshots_per_pane: u32,
    },

    /// Show server status
    Status,

    /// Stop the running server
    Stop,

    /// User management
    User {
        #[command(subcommand)]
        command: UserCommand,
    },
}

#[derive(Subcommand)]
enum UserCommand {
    /// Add a new user
    Add {
        /// Username
        username: String,
    },
    /// Remove a user
    Remove {
        /// User UUID
        uuid: String,
    },
    /// List all users
    List,
}

fn get_home_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".maal")
}

fn get_pid_file() -> PathBuf {
    get_home_dir().join("server.pid")
}

fn get_log_file() -> PathBuf {
    get_home_dir().join("server.log")
}

fn write_pid_file(pid: u32) -> Result<()> {
    let path = get_pid_file();
    fs::write(&path, pid.to_string()).context("failed to write PID file")?;
    Ok(())
}

fn read_pid_file() -> Result<u32> {
    let path = get_pid_file();
    let data = fs::read_to_string(&path).context("failed to read PID file")?;
    let pid: u32 = data.trim().parse().context("invalid PID in file")?;
    Ok(pid)
}

fn get_server_info_file() -> PathBuf {
    get_home_dir().join("server.info")
}

fn write_server_info(port: u16) -> Result<()> {
    let info = serde_json::json!({
        "port": port,
    });
    let path = get_server_info_file();
    fs::write(&path, serde_json::to_string(&info)?).context("failed to write server info")?;
    Ok(())
}

fn read_server_info() -> Result<serde_json::Value> {
    let path = get_server_info_file();
    let data = fs::read_to_string(&path).context("failed to read server info")?;
    let info: serde_json::Value =
        serde_json::from_str(&data).context("failed to parse server info")?;
    Ok(info)
}

fn is_process_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

fn handle_status() -> Result<()> {
    let pid_file = get_pid_file();
    if !pid_file.exists() {
        println!("Server is not running");
        return Ok(());
    }

    let pid = read_pid_file()?;
    if is_process_running(pid) {
        let port = read_server_info()
            .ok()
            .and_then(|info| info.get("port").and_then(|p| p.as_u64()).map(|p| p as u16))
            .unwrap_or(50051);
        println!("Server is running (PID: {}, Port: {})", pid, port);
    } else {
        println!("Server is not running (stale PID file)");
        let _ = fs::remove_file(&pid_file);
    }
    Ok(())
}

fn handle_stop() -> Result<()> {
    let pid_file = get_pid_file();
    if !pid_file.exists() {
        println!("Server is not running");
        return Ok(());
    }

    let pid = read_pid_file()?;
    if !is_process_running(pid) {
        println!("Server is not running (stale PID file)");
        let _ = fs::remove_file(&pid_file);
        return Ok(());
    }

    println!("Stopping server (PID: {})...", pid);
    unsafe {
        libc::kill(pid as i32, libc::SIGTERM);
    }

    let mut attempts = 0;
    while is_process_running(pid) && attempts < 50 {
        std::thread::sleep(std::time::Duration::from_millis(100));
        attempts += 1;
    }

    if is_process_running(pid) {
        println!("Server did not stop gracefully, sending SIGKILL...");
        unsafe {
            libc::kill(pid as i32, libc::SIGKILL);
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }

    let _ = fs::remove_file(&pid_file);
    println!("Server stopped");
    Ok(())
}

fn handle_user_command(cmd: &UserCommand) -> Result<()> {
    let home = get_home_dir();
    fs::create_dir_all(&home).context("failed to create .maal directory")?;

    match cmd {
        UserCommand::Add { username } => {
            let mut manager = users::UserManager::new(&home)?;
            let user = manager.add_user(username)?;
            println!("Created user:");
            println!("  Username: {}", user.username);
            println!("  UUID:     {}", user.uuid);
        }
        UserCommand::Remove { uuid } => {
            let mut manager = users::UserManager::new(&home)?;
            let user = manager.remove_user(uuid)?;
            println!("Removed user: {} ({})", user.username, user.uuid);
        }
        UserCommand::List => {
            let manager = users::UserManager::new(&home)?;
            let users = manager.list_users();
            if users.is_empty() {
                println!("No users configured");
            } else {
                println!("Users:");
                for user in users {
                    println!("  {} ({})", user.username, user.uuid);
                }
            }
        }
    }
    Ok(())
}

async fn handle_start(
    host: &str,
    port: u16,
    db_path: Option<&str>,
    remote_db_url: Option<&str>,
    remote_db_token: Option<&str>,
    addons_dir: Option<&str>,
    foreground: bool,
    auto_save_interval: u64,
    max_snapshots_per_pane: u32,
) -> Result<()> {
    // Check if server is already running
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

    // Ensure .maal directory exists
    let home = get_home_dir();
    fs::create_dir_all(&home).context("failed to create .maal directory")?;

    // Daemonize unless --foreground is set
    if !foreground {
        let log_path = get_log_file();
        let log_file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)
            .context("failed to open log file")?;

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
                println!(
                    "Server started in background (log: {})",
                    get_log_file().display()
                );
                return Ok(());
            }
            Err(e) => {
                anyhow::bail!("Failed to daemonize: {}", e);
            }
        }
    }

    // Write PID file for foreground mode
    write_pid_file(std::process::id())?;
    write_server_info(port)?;

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    tracing::info!("Starting maal-server (foreground mode)");

    let database = if let Some(url) = remote_db_url {
        db::Database::new_remote(url, remote_db_token.unwrap_or("")).await?
    } else {
        let path = db_path.unwrap_or("maal.db");
        db::Database::new_local(path).await?
    };

    database.migrate().await?;

    let db = Arc::new(Mutex::new(database));
    let pty_mux = Arc::new(Mutex::new(PtyMux::new()));

    // Ensure local server exists
    {
        let db_lock = db.lock().await;
        if db_lock.get_server_by_name("local").await?.is_none() {
            let local_server = Server::new_local();
            db_lock.upsert_server(&local_server).await?;
            tracing::info!("Created default local server");
        }
    }

    // Initialize addon manager
    let addons_path = addons_dir.map(std::path::PathBuf::from).unwrap_or_else(|| {
        dirs::home_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join(".maal")
            .join("addons")
    });
    let mut addon_manager = addon_manager::AddonManager::new(addons_path);
    if let Err(e) = addon_manager.load_all() {
        tracing::warn!("Failed to load some addons: {}", e);
    }
    let addon_manager = Arc::new(Mutex::new(addon_manager));

    // Initialize workspace addon manager
    let workspace_addons_dir = dirs::home_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join(".maal")
        .join("workspace-addons");
    let mut workspace_addon_manager =
        workspace_addon_manager::WorkspaceAddonManager::new(workspace_addons_dir);
    if let Err(e) = workspace_addon_manager.load_all() {
        tracing::warn!("Failed to load some workspace addons: {}", e);
    }
    let workspace_addon_manager = Arc::new(Mutex::new(workspace_addon_manager));

    // Initialize notification manager
    let notification_manager =
        Arc::new(Mutex::new(notification_manager::NotificationManager::new()));

    // Initialize snapshot manager
    let snapshot_manager = Arc::new(Mutex::new(snapshot_manager::SnapshotManager::new()));

    // Initialize auto-save manager
    let auto_save_manager = if auto_save_interval > 0 {
        Some(Arc::new(snapshot_manager::AutoSaveManager::new(
            auto_save_interval,
            max_snapshots_per_pane,
        )))
    } else {
        None
    };

    // Start auto-save task if enabled
    if let Some(ref auto_save) = auto_save_manager {
        let auto_save = auto_save.clone();
        let snapshot_mgr = snapshot_manager.clone();
        let db_clone = db.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(auto_save.interval());
            loop {
                interval.tick().await;
                auto_save
                    .save_all_active_panes(&snapshot_mgr, &db_clone)
                    .await;
            }
        });
    }

    let addr = format!("{}:{}", host, port);
    tracing::info!("Starting maal-server on {}", addr);

    grpc_service::serve(
        db,
        pty_mux,
        addon_manager,
        workspace_addon_manager,
        notification_manager,
        snapshot_manager,
        &addr,
    )
    .await
    .map_err(|e| anyhow::anyhow!(e))?;

    // Clean up PID file on exit
    let _ = fs::remove_file(&pid_file);

    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();

    match &args.command {
        Commands::Start {
            host,
            port,
            db_path,
            remote_db_url,
            remote_db_token,
            addons_dir,
            foreground,
            auto_save_interval,
            max_snapshots_per_pane,
        } => {
            handle_start(
                host,
                *port,
                db_path.as_deref(),
                remote_db_url.as_deref(),
                remote_db_token.as_deref(),
                addons_dir.as_deref(),
                *foreground,
                *auto_save_interval,
                *max_snapshots_per_pane,
            )
            .await
        }
        Commands::Status => handle_status(),
        Commands::Stop => handle_stop(),
        Commands::User { command } => handle_user_command(command),
    }
}
