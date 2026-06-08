mod client;
mod commands;

use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(name = "maal", about = "Maal multiplexer CLI", version)]
struct Cli {
    #[command(subcommand)]
    command: Commands,

    /// Server address to connect to
    #[arg(long, global = true, default_value = "http://127.0.0.1:50051")]
    server_addr: String,

    /// Output as JSON (for programmatic consumption)
    #[arg(long, global = true)]
    json: bool,
}

#[derive(Subcommand)]
enum Commands {
    /// Server management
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

    /// Mise dev tools management
    Mise {
        #[command(subcommand)]
        command: commands::mise::MiseCommand,
    },

    /// Session state management
    Session {
        #[command(subcommand)]
        command: commands::session::SessionCommand,
    },

    /// Start WebSocket PTY proxy server (used by Tauri app)
    ServeWs {
        /// WebSocket listen address
        #[arg(long, default_value = "127.0.0.1:0")]
        addr: String,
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
        Commands::Mise { command: commands::mise::MiseCommand::Setup { stable } } => {
            return commands::mise::run_setup(*stable).await;
        }
        Commands::ServeWs { addr } => {
            return commands::serve_ws::serve_ws(&cli.server_addr, addr)
                .await
                .map_err(|e| anyhow::anyhow!(e));
        }
        _ => {}
    }

    let mut conn = client::GrpcClient::connect(&cli.server_addr).await?;

    match cli.command {
        Commands::Server { command } => commands::server::run(command, &mut conn, cli.json).await,
        Commands::Workspace { command } => commands::workspace::run(command, &mut conn, cli.json).await,
        Commands::Pane { command } => commands::pane::run(command, &mut conn, cli.json).await,
        Commands::Mise { command } => commands::mise::run(command, &mut conn, cli.json).await,
        Commands::Session { command } => commands::session::run(command, &mut conn, cli.json).await,
        Commands::ServeWs { .. } => unreachable!(),
    }
}
