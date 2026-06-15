mod client;
mod commands;
mod table;

use anyhow::Context;
use clap::{Parser, Subcommand};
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

    /// Notification management
    Notification {
        #[command(subcommand)]
        command: commands::notification::NotificationCommand,
    },

    /// Addon management
    Addon {
        #[command(subcommand)]
        command: commands::addon::AddonCommand,
    },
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
        Commands::Workspace { command } => {
            commands::workspace::run(command, &mut conn, cli.json).await
        }
        Commands::Pane { command } => commands::pane::run(command, &mut conn, cli.json).await,
        Commands::Session { command } => commands::session::run(command, &mut conn, cli.json).await,
        Commands::Scrollback { command } => commands::scrollback::run(command, &mut conn, cli.json).await,
        Commands::Notification { command } => {
            commands::notification::run(command, &mut conn, cli.json).await
        }
        Commands::Addon { command } => commands::addon::run(command, &mut conn, cli.json).await,
    }
}
