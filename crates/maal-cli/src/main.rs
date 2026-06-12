mod client;
mod commands;
mod table;
mod users;

use anyhow::Context;
use clap::{Parser, Subcommand};
use colored::Colorize;
use std::fs;
use std::path::PathBuf;

#[derive(Parser)]
#[command(name = "maal", about = "Maal CLI", version)]
struct Cli {
    #[command(subcommand)]
    command: Commands,

    /// Server address to connect to
    #[arg(long, global = true, default_value = "http://127.0.0.1:50051")]
    server_addr: String,

    /// Server name to use (for looking up stored user ID)
    #[arg(long, global = true, default_value = "local")]
    server: String,

    /// User UUID for authentication (overrides stored UUID)
    #[arg(long, global = true)]
    user_uuid: Option<String>,

    /// Output as JSON (for programmatic consumption)
    #[arg(long, global = true)]
    json: bool,
}

#[derive(Subcommand)]
enum Commands {
    /// Show version information
    Version,

    /// Server management (local commands, no server connection needed)
    Server {
        #[command(subcommand)]
        command: commands::server::ServerCommand,
    },

    /// User management (local commands, no server connection needed)
    User {
        #[command(subcommand)]
        command: UserCommand,
    },

    /// Workspace management
    Workspace {
        #[command(subcommand)]
        command: commands::workspace::WorkspaceCommand,
    },

    /// Pane management
    Pane {
        #[command(subcommand)]
        command: commands::pane::PaneCommand,
    },

    /// Session state management
    Session {
        #[command(subcommand)]
        command: commands::session::SessionCommand,
    },

    /// Scrollback management
    Scrollback {
        #[command(subcommand)]
        command: commands::scrollback::ScrollbackCommand,
    },

    /// Session state (focused workspace/pane)
    SessionState {
        #[command(subcommand)]
        command: commands::session_state::SessionStateCommand,
    },

    /// Workspace order management
    WorkspaceOrder {
        #[command(subcommand)]
        command: commands::workspace_order::WorkspaceOrderCommand,
    },

    /// Addon management
    Addon {
        #[command(subcommand)]
        command: commands::addon::AddonCommand,
    },

    /// Notification management
    Notification {
        #[command(subcommand)]
        command: commands::notification::NotificationCommand,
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
    Ls,
}

fn get_home_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".maal")
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("warn")),
        )
        .init();

    let cli = Cli::parse();

    // Handle commands that don't need server connection
    match &cli.command {
        Commands::Version => {
            println!("{} {}", env!("CARGO_PKG_NAME"), env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        Commands::Server { command } => {
            return commands::server::run(command.clone(), cli.json).await;
        }
        Commands::User { command } => {
            return handle_user_command(command);
        }
        _ => {}
    }

    // For commands that need server connection, resolve user UUID
    let user_uuid = cli.user_uuid
        .or_else(|| commands::server::get_server_user_uuid(&cli.server))
        .unwrap_or_else(|| {
            eprintln!("Error: --user-uuid is required (or add it with 'server add --user-uuid <UUID>')");
            eprintln!("Usage: maal --server <name> --user-uuid <UUID> <command>");
            std::process::exit(1);
        });

    let mut conn = client::GrpcClient::connect(&cli.server_addr, &user_uuid).await?;

    match cli.command {
        Commands::Version => unreachable!(),
        Commands::Server { .. } => unreachable!(),
        Commands::User { .. } => unreachable!(),
        Commands::Workspace { command } => {
            commands::workspace::run(command, &mut conn, &cli.server, cli.json).await
        }
        Commands::Pane { command } => commands::pane::run(command, &mut conn, cli.json).await,
        Commands::Session { command } => commands::session::run(command, &mut conn, cli.json).await,
        Commands::Scrollback { command } => commands::scrollback::run(command, &mut conn, cli.json).await,
        Commands::SessionState { command } => commands::session_state::run(command, &mut conn, cli.json).await,
        Commands::WorkspaceOrder { command } => commands::workspace_order::run(command, &mut conn, cli.json).await,
        Commands::Addon { command } => commands::addon::run(command, &mut conn, cli.json).await,
        Commands::Notification { command } => {
            commands::notification::run(command, &mut conn, cli.json).await
        }
    }
}

fn handle_user_command(command: &UserCommand) -> anyhow::Result<()> {
    let home = get_home_dir();
    fs::create_dir_all(&home).context("failed to create .maal directory")?;

    match command {
        UserCommand::Add { username } => {
            let mut manager = users::UserManager::new(&home)?;
            let user = manager.add_user(username)?;
            println!("Created user:");
            println!("  Username: {}", user.username);
            println!("  ID:       {}", user.uuid);
        }
        UserCommand::Remove { uuid } => {
            let mut manager = users::UserManager::new(&home)?;
            let user = manager.remove_user(uuid)?;
            println!("Removed user: {} ({})", user.username, user.uuid);
        }
        UserCommand::Ls => {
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
