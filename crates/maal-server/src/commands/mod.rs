pub(crate) mod logs;
pub(crate) mod start;
pub(crate) mod status;
pub(crate) mod stop;
pub(crate) mod user;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::fs;
use std::path::{Path, PathBuf};

use crate::constant::defaults::{DEFAULT_HOST, DEFAULT_PORT};
pub(crate) use crate::constant::paths::get_admin_socket_path;
use crate::constant::paths::{get_pid_file, get_server_info_file};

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
        /// Data directory for all server files (default: ~/.maal/)
        #[arg(long)]
        dir: Option<String>,

        /// Server host
        #[arg(long, default_value = DEFAULT_HOST)]
        host: String,

        /// Server port
        #[arg(long, default_value_t = DEFAULT_PORT)]
        port: u16,

        /// Run in foreground
        #[arg(long)]
        foreground: bool,
    },

    /// Show server status
    Status,

    /// Stop the running server
    Stop,

    /// Show server logs
    Logs {
        /// Follow log output (like tail -f)
        #[arg(long, short)]
        follow: bool,
    },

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

pub(crate) fn get_default_data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".maal")
}

pub(crate) fn get_data_dir(dir: Option<&str>) -> PathBuf {
    dir.map(PathBuf::from)
        .unwrap_or_else(get_default_data_dir)
}

pub(crate) fn write_pid_file(data_dir: &Path, pid: u32) -> Result<()> {
    let path = get_pid_file(data_dir);
    fs::write(&path, pid.to_string()).context("failed to write PID file")?;
    Ok(())
}

pub(crate) fn read_pid_file(data_dir: &Path) -> Result<u32> {
    let path = get_pid_file(data_dir);
    let data = fs::read_to_string(&path).context("failed to read PID file")?;
    let pid: u32 = data.trim().parse().context("invalid PID in file")?;
    Ok(pid)
}

pub(crate) fn write_server_info(data_dir: &Path, port: u16) -> Result<()> {
    let info = serde_json::json!({
        "port": port,
    });
    let path = get_server_info_file(data_dir);
    fs::write(&path, serde_json::to_string(&info)?).context("failed to write server info")?;
    Ok(())
}

pub(crate) fn read_server_info(data_dir: &Path) -> Result<serde_json::Value> {
    let path = get_server_info_file(data_dir);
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
            dir,
            host,
            port,
            foreground,
        } => {
            let data_dir = get_data_dir(dir.as_deref());
            start::daemonize(*foreground, &data_dir, host, *port)?;
            let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
            rt.block_on(start::handle_start(&data_dir, host, *port))
        }
        Commands::Status => status::handle_status(),
        Commands::Stop => stop::handle_stop(),
        Commands::Logs { follow } => logs::handle_logs(*follow),
        Commands::User { command } => {
            let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
            rt.block_on(user::handle_user_command(command))
        }
    }
}
