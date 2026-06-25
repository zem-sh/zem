pub(crate) mod integration;
pub(crate) mod start;
pub(crate) mod status;
pub(crate) mod stop;
pub(crate) mod user;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::fs;
use std::path::PathBuf;

use crate::constant::defaults::{DEFAULT_HOST, DEFAULT_PORT};

#[derive(Parser)]
#[command(
    name = "maal-server",
    about = "Maal - Remote workspace management system",
    version
)]
pub struct Args {
    #[command(subcommand)]
    pub command: Commands,
}

#[derive(Subcommand)]
pub enum Commands {
    /// Start the server
    Start {
        /// Server host
        #[arg(long, default_value = DEFAULT_HOST)]
        host: String,

        /// Server port
        #[arg(long, default_value_t = DEFAULT_PORT)]
        port: u16,

        /// Database file path (default: ~/.maal/maal.db)
        #[arg(long)]
        database_path: Option<String>,

        /// Addons directory (default: ~/.maal/addon)
        #[arg(long)]
        addons_dir: Option<String>,

        /// Run in foreground
        #[arg(long)]
        foreground: bool,
    },

    /// Show server status
    Status,

    /// Stop the running server
    Stop,

    /// Print shell integration snippets for command status tracking
    Integration,

    /// User management
    User {
        #[command(subcommand)]
        command: UserCommand,
    },
}

#[derive(Subcommand)]
pub enum UserCommand {
    /// Add a new user
    Add { username: String },
    /// Remove a user by UUID or username
    Rm {
        /// UUID or username
        user: String,
    },
    /// List all users
    Ls,
}

use crate::constant::paths::{
    ADDON_DIR, ADMIN_SOCKET, LOG_FILE, MAAL_DIR, PID_FILE, SERVER_INFO_FILE,
};

pub(crate) fn get_home_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(MAAL_DIR)
}

pub(crate) fn get_pid_file() -> PathBuf {
    get_home_dir().join(PID_FILE)
}

pub(crate) fn get_log_file() -> PathBuf {
    get_home_dir().join(LOG_FILE)
}

pub(crate) fn get_server_info_file() -> PathBuf {
    get_home_dir().join(SERVER_INFO_FILE)
}

pub(crate) fn get_admin_socket_path() -> PathBuf {
    get_home_dir().join(ADMIN_SOCKET)
}

pub(crate) fn get_addons_dir() -> PathBuf {
    get_home_dir().join(ADDON_DIR)
}

pub(crate) fn write_pid_file(pid: u32) -> Result<()> {
    let path = get_pid_file();
    fs::write(&path, pid.to_string()).context("failed to write PID file")?;
    Ok(())
}

pub(crate) fn read_pid_file() -> Result<u32> {
    let path = get_pid_file();
    let data = fs::read_to_string(&path).context("failed to read PID file")?;
    let pid: u32 = data.trim().parse().context("invalid PID in file")?;
    Ok(pid)
}

pub(crate) fn write_server_info(port: u16) -> Result<()> {
    let info = serde_json::json!({
        "port": port,
    });
    let path = get_server_info_file();
    fs::write(&path, serde_json::to_string(&info)?).context("failed to write server info")?;
    Ok(())
}

pub(crate) fn read_server_info() -> Result<serde_json::Value> {
    let path = get_server_info_file();
    let data = fs::read_to_string(&path).context("failed to read server info")?;
    let info: serde_json::Value =
        serde_json::from_str(&data).context("failed to parse server info")?;
    Ok(info)
}

pub(crate) fn is_process_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

pub fn run() -> Result<()> {
    let args = Args::parse();

    match &args.command {
        Commands::Start {
            host,
            port,
            database_path,
            addons_dir,
            foreground,
        } => {
            start::daemonize(*foreground)?;
            let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
            rt.block_on(start::handle_start(
                host,
                *port,
                database_path.as_deref(),
                addons_dir.as_deref(),
                *foreground,
            ))
        }
        Commands::Status => status::handle_status(),
        Commands::Stop => stop::handle_stop(),
        Commands::Integration => integration::handle_integration(),
        Commands::User { command } => {
            let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
            rt.block_on(user::handle_user_command(command))
        }
    }
}
