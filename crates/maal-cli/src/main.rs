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
    #[arg(long, short = 'j', global = true)]
    json: bool,
}

#[derive(Subcommand)]
enum Commands {
    /// Show version information
    Version,

    /// Connection management (local commands, no server connection needed)
    Connection {
        #[command(subcommand)]
        command: commands::connection::ConnectionCommand,
    },

    /// Workspace management
    Workspace {
        #[command(subcommand)]
        command: commands::workspace::WorkspaceCommand,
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

    /// Command execution
    Command {
        #[command(subcommand)]
        command: commands::command::CommandCommand,
    },

    /// User management
    User {
        #[command(subcommand)]
        command: commands::user::UserCommand,
    },

    /// Event streaming
    Events {
        #[command(subcommand)]
        command: commands::events::EventsCommand,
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
    let connection_name = match &cli.command {
        Commands::Version => {
            println!("{} {}", env!("CARGO_PKG_NAME"), env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        Commands::Connection { command, .. } => {
            return commands::connection::run(command.clone(), cli.json).await;
        }
        Commands::Workspace { command } => {
            match command {
                commands::workspace::WorkspaceCommand::Ls { connection } => connection.clone(),
                commands::workspace::WorkspaceCommand::Create { connection, .. } => connection.clone(),
                _ => "local".to_string(),
            }
        }
        Commands::Notification { command } => {
            match command {
                commands::notification::NotificationCommand::Ls { connection, .. } => connection.clone(),
                commands::notification::NotificationCommand::Push { connection, .. } => connection.clone(),
                _ => "local".to_string(),
            }
        }
        Commands::Addon { command } => {
            match command {
                _ => "local".to_string(),
            }
        }
        Commands::Command { .. } => "local".to_string(),
        Commands::User { command } => {
            match command {
                _ => "local".to_string(),
            }
        }
        Commands::Events { .. } => "local".to_string(),
    };

    // For commands that need server connection, resolve connection config
    let server_entry = commands::connection::get_server_by_name(&connection_name)
        .unwrap_or_else(|| {
            eprintln!("Error: connection '{}' not found. Run 'maal connection add' first.", connection_name);
            std::process::exit(1);
        });

    let user_uuid = server_entry.user.unwrap_or_else(|| {
        eprintln!("Error: no user UUID configured for connection '{}'.", connection_name);
        std::process::exit(1);
    });

    let server_addr = format!("http://{}", server_entry.address);
    let mut conn = client::GrpcClient::connect(&server_addr, &user_uuid).await?;

    match cli.command {
        Commands::Version => unreachable!(),
        Commands::Connection { .. } => unreachable!(),
        Commands::Workspace { command } => {
            commands::workspace::run(command, &mut conn, cli.json).await
        }
        Commands::Notification { command } => {
            commands::notification::run(command, &mut conn, cli.json).await
        }
        Commands::Addon { command } => commands::addon::run(command, &mut conn, cli.json).await,
        Commands::Command { command } => commands::command::run(command, &mut conn, cli.json).await,
        Commands::User { command } => commands::user::run(command, &mut conn, cli.json).await,
        Commands::Events { command } => commands::events::run(command, &mut conn, cli.json).await,
    }
}
