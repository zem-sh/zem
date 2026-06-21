mod client;
mod commands;
mod table;

use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(name = "maal", about = "Maal CLI", version)]
struct Cli {
    #[command(subcommand)]
    command: Commands,

    /// Output as JSON (for programmatic consumption)
    #[arg(long, global = true)]
    json: bool,
}

#[derive(Subcommand)]
enum Commands {
    /// Show version information
    Version,

    /// Server management (local commands, no server connection needed)
    Connection {
        /// Server address to connect to
        #[arg(long, default_value = "http://127.0.0.1:50051")]
        server_addr: String,

        /// Server name to use (for looking up stored user ID)
        #[arg(long, default_value = "local")]
        server: String,

        /// User UUID for authentication (overrides stored UUID)
        #[arg(long)]
        user_uuid: Option<String>,

        #[command(subcommand)]
        command: commands::connection::ConnectionCommand,
    },

    /// Workspace management
    Workspace {
        #[command(subcommand)]
        command: commands::workspace::WorkspaceCommand,
    },

    /// Tab management
    Tab {
        #[command(subcommand)]
        command: commands::tab::TabCommand,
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
        Commands::Connection { command, .. } => {
            return commands::connection::run(command.clone(), cli.json).await;
        }
        _ => {}
    }

    // For commands that need server connection, resolve user UUID from stored config
    let user_uuid = commands::connection::get_server_user_uuid("local")
        .unwrap_or_else(|| {
            eprintln!("Error: no connection configured. Run 'maal connection add' first.");
            std::process::exit(1);
        });

    let server_addr = "http://127.0.0.1:50051".to_string();
    let mut conn = client::GrpcClient::connect(&server_addr, &user_uuid).await?;

    match cli.command {
        Commands::Version => unreachable!(),
        Commands::Connection { .. } => unreachable!(),
        Commands::Workspace { command } => {
            commands::workspace::run(command, &mut conn, cli.json).await
        }
        Commands::Tab { command } => commands::tab::run(command, &mut conn, cli.json).await,
        Commands::Pane { command } => commands::pane::run(command, &mut conn, cli.json).await,
        Commands::Session { command } => commands::session::run(command, &mut conn, cli.json).await,
        Commands::Notification { command } => {
            commands::notification::run(command, &mut conn, cli.json).await
        }
        Commands::Addon { command } => commands::addon::run(command, &mut conn, cli.json).await,
    }
}
