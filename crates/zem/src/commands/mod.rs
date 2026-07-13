pub mod addon;
pub mod clone;
pub mod command;
pub mod connection;
pub mod environment;
pub mod event;
pub mod logs;
pub mod notification;
pub mod pane;
pub mod preset;
pub mod server_user;
pub mod session;
pub mod start;
pub mod status;
pub mod stop;
pub mod tab;
pub mod task;
pub mod user;
pub mod variable;
pub mod workspace;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::fs;
use std::path::{Path, PathBuf};

use crate::constant::defaults::{DEFAULT_HOST, DEFAULT_PORT};
use crate::constant::paths::{get_pid_file, get_server_info_file};

#[derive(Parser)]
#[command(
    name = "zem",
    about = "Zem - Remote workspace management system",
    version
)]
pub struct Args {
    #[command(subcommand)]
    pub command: Commands,

    /// Output as JSON (for programmatic consumption)
    #[arg(long, short = 'j', global = true)]
    pub json: bool,
}

#[derive(Subcommand)]
pub enum Commands {
    /// Show version information
    Version,

    /// Connection management (local commands, no server connection needed)
    Connection {
        #[command(subcommand)]
        command: connection::ConnectionCommand,
    },

    /// Server management
    Server {
        #[command(subcommand)]
        command: ServerCommand,
    },

    /// Session management
    Session {
        #[command(subcommand)]
        command: session::SessionCommand,
    },

    /// Workspace management
    Workspace {
        #[command(subcommand)]
        command: workspace::WorkspaceCommand,
    },

    /// Notification management
    Notification {
        #[command(subcommand)]
        command: notification::NotificationCommand,
    },

    /// Addon management
    Addon {
        #[command(subcommand)]
        command: addon::AddonCommand,
    },

    /// Command execution
    Command {
        #[command(subcommand)]
        command: command::CommandCommand,
    },

    /// Event streaming
    Event {
        #[command(subcommand)]
        command: event::EventCommand,
    },

    /// Preset management
    Preset {
        #[command(subcommand)]
        command: preset::PresetCommand,
    },

    /// User management
    User {
        #[command(subcommand)]
        command: user::UserCommand,
    },

    /// Task management
    Task {
        #[command(subcommand)]
        command: task::TaskCommand,
    },

    /// Tab management
    Tab {
        #[command(subcommand)]
        command: tab::TabCommand,
    },

    /// Pane management
    Pane {
        #[command(subcommand)]
        command: pane::PaneCommand,
    },

    /// Environment management
    Environment {
        #[command(subcommand)]
        command: environment::EnvironmentCommand,
    },

    /// Variable management
    Variable {
        #[command(subcommand)]
        command: variable::VariableCommand,
    },
}

#[derive(Subcommand, Clone)]
pub enum ServerCommand {
    /// Start the server
    Start {
        /// Data directory for all server files (default: ~/.zem/)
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

        /// Kill any existing server process before starting
        #[arg(long, short)]
        force: bool,
    },

    /// Show server status
    Status,

    /// Stop the running server
    Stop,

    /// Restart the server
    Restart,

    /// Show server logs
    Logs {
        /// Follow log output (like tail -f)
        #[arg(long, short)]
        follow: bool,
    },

    /// User management (admin)
    User {
        #[command(subcommand)]
        command: ServerUserCommand,
    },
}

#[derive(Subcommand, Clone)]
pub enum ServerUserCommand {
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
        .join(".zem")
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

pub(crate) fn write_server_info(data_dir: &Path, host: &str, port: u16) -> Result<()> {
    let info = serde_json::json!({
        "host": host,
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
        Commands::Version => {
            println!("{} {}", env!("CARGO_PKG_NAME"), env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        Commands::Connection { command, .. } => {
            let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
            return rt.block_on(connection::run(command.clone(), args.json));
        }
        Commands::Server { command } => match command {
            ServerCommand::Start {
                dir,
                host,
                port,
                foreground,
                force,
            } => {
                let data_dir = get_data_dir(dir.as_deref());
                start::daemonize(*foreground, *force, &data_dir, host, *port)?;
                let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
                return rt.block_on(start::handle_start(&data_dir, host, *port));
            }
            ServerCommand::Status => return status::handle_status(),
            ServerCommand::Stop => return stop::handle_stop(),
            ServerCommand::Restart => {
                let _ = stop::handle_stop();
                let data_dir = get_data_dir(None);
                let info = read_server_info(&data_dir).ok();
                let host = info.as_ref()
                    .and_then(|i| i.get("host"))
                    .and_then(|h| h.as_str())
                    .unwrap_or(DEFAULT_HOST)
                    .to_string();
                let port = info.as_ref()
                    .and_then(|i| i.get("port"))
                    .and_then(|p| p.as_u64())
                    .map(|p| p as u16)
                    .unwrap_or(DEFAULT_PORT);
                start::daemonize(false, true, &data_dir, &host, port)?;
                let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
                return rt.block_on(start::handle_start(&data_dir, &host, port));
            }
            ServerCommand::Logs { follow } => return logs::handle_logs(*follow),
            ServerCommand::User { command } => {
                let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
                return rt.block_on(server_user::handle_user_command(command, args.json));
            }
        },
        Commands::Preset { command } => {
            let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
            return rt.block_on(preset::run(command.clone(), args.json));
        }
        _ => {}
    }

    // For commands that need server connection, resolve connection config
    let connection_name = match &args.command {
        Commands::Workspace { command } => {
            match command {
                workspace::WorkspaceCommand::Ls { connection, .. } => connection.clone(),
                workspace::WorkspaceCommand::Create { connection, .. } => connection.clone(),
                _ => "local".to_string(),
            }
        }
        Commands::Session { .. } => "local".to_string(),
        Commands::Notification { .. } => "local".to_string(),
        Commands::Addon { .. } => "local".to_string(),
        Commands::Command { .. } => "local".to_string(),
        Commands::Event { .. } => "local".to_string(),
        Commands::User { .. } => "local".to_string(),
        Commands::Task { .. } => "local".to_string(),
        Commands::Tab { .. } => "local".to_string(),
        Commands::Pane { .. } => "local".to_string(),
        Commands::Environment { .. } => "local".to_string(),
        Commands::Variable { .. } => "local".to_string(),
        _ => unreachable!(),
    };

    let _server_entry = connection::get_server_by_name(&connection_name)
        .unwrap_or_else(|| {
            eprintln!("Error: connection '{}' not found. Run 'zem connection add' first.", connection_name);
            std::process::exit(1);
        });

    let rt = tokio::runtime::Runtime::new().context("failed to create Tokio runtime")?;
    rt.block_on(async {
        match &args.command {
            Commands::Workspace { command } => {
                workspace::run(command.clone(), args.json).await
            }
            Commands::Session { command } => {
                session::run(command.clone(), args.json).await
            }
            Commands::Notification { command } => {
                notification::run(command.clone(), args.json).await
            }
            Commands::Addon { command } => addon::run(command.clone(), args.json).await,
            Commands::Command { command } => command::run(command.clone(), args.json).await,
            Commands::Event { command } => event::run(command.clone(), args.json).await,
            Commands::User { command } => user::run(command.clone(), args.json).await,
            Commands::Task { command } => task::run(command.clone(), args.json).await,
            Commands::Tab { command } => tab::run(command.clone(), args.json).await,
            Commands::Pane { command } => pane::run(command.clone(), args.json).await,
            Commands::Environment { command } => environment::run(command.clone(), args.json).await,
            Commands::Variable { command } => variable::run(command.clone(), args.json).await,
            _ => unreachable!(),
        }
    })
}
