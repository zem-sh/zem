use clap::Subcommand;
use colored::Colorize;
use tabled::{Table, Tabled};

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum ServerCommand {
    /// List all servers
    List,

    /// Add a new server
    Add {
        /// Server name
        #[arg(long)]
        name: String,

        /// Server host (for remote servers)
        #[arg(long, default_value = "127.0.0.1")]
        host: String,

        /// Server port
        #[arg(long, default_value_t = 50051)]
        port: u32,

        /// Mark as local server
        #[arg(long)]
        local: bool,
    },

    /// Remove a server
    Remove {
        /// Server name or UUID
        #[arg(value_name = "SERVER")]
        server: String,
    },

    /// Connect to a server
    Connect {
        /// Server name or UUID
        #[arg(value_name = "SERVER")]
        server: String,
    },

    /// Show server status
    Status,
}

#[derive(Tabled)]
struct ServerRow {
    #[tabled(rename = "NAME")]
    name: String,
    #[tabled(rename = "HOST")]
    host: String,
    #[tabled(rename = "PORT")]
    port: String,
    #[tabled(rename = "LOCAL")]
    local: String,
    #[tabled(rename = "STATUS")]
    status: String,
}

pub async fn run(cmd: ServerCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        ServerCommand::List => {
            let servers = client.list_servers().await?;
            if json {
                let items: Vec<serde_json::Value> = servers
                    .iter()
                    .map(|s| serde_json::json!({
                        "uuid": s.uuid,
                        "name": s.name,
                        "host": s.host,
                        "port": s.port,
                        "is_local": s.is_local,
                        "status": s.status,
                        "created_at": s.created_at,
                        "updated_at": s.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if servers.is_empty() {
                println!("{}", "No servers configured.".dimmed());
                return Ok(());
            }

            let rows: Vec<ServerRow> = servers
                .iter()
                .map(|s| ServerRow {
                    name: s.name.clone(),
                    host: s.host.clone(),
                    port: s.port.to_string(),
                    local: if s.is_local { "yes" } else { "no" }.to_string(),
                    status: match s.status.as_str() {
                        "connected" => "connected".green().to_string(),
                        "error" => "error".red().to_string(),
                        _ => "disconnected".yellow().to_string(),
                    },
                })
                .collect();

            println!("{}", Table::new(&rows).to_string());
        }

        ServerCommand::Add {
            name,
            host,
            port,
            local,
        } => {
            let server = client.add_server(&name, &host, port, local).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": server.uuid,
                    "name": server.name,
                    "host": server.host,
                    "port": server.port,
                    "is_local": server.is_local,
                    "status": server.status,
                    "created_at": server.created_at,
                    "updated_at": server.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Server '{}' added (uuid: {})",
                "✓".green().bold(),
                server.name.cyan(),
                server.uuid.dimmed()
            );
        }

        ServerCommand::Remove { server } => {
            let servers = client.list_servers().await?;
            let target = servers
                .iter()
                .find(|s| s.name == server || s.uuid == server)
                .ok_or_else(|| anyhow::anyhow!("server '{}' not found", server))?;

            client.remove_server(&target.uuid).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Server '{}' removed",
                "✓".green().bold(),
                target.name.cyan()
            );
        }

        ServerCommand::Connect { server } => {
            let servers = client.list_servers().await?;
            let target = servers
                .iter()
                .find(|s| s.name == server || s.uuid == server)
                .ok_or_else(|| anyhow::anyhow!("server '{}' not found", server))?;

            let updated = client.connect_server(&target.uuid).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": updated.uuid,
                    "name": updated.name,
                    "host": updated.host,
                    "port": updated.port,
                    "is_local": updated.is_local,
                    "status": updated.status,
                    "created_at": updated.created_at,
                    "updated_at": updated.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Connected to '{}' ({})",
                "✓".green().bold(),
                updated.name.cyan(),
                format!("{}:{}", updated.host, updated.port).dimmed()
            );
        }

        ServerCommand::Status => {
            let servers = client.list_servers().await?;
            if json {
                let items: Vec<serde_json::Value> = servers
                    .iter()
                    .map(|s| serde_json::json!({
                        "uuid": s.uuid,
                        "name": s.name,
                        "host": s.host,
                        "port": s.port,
                        "is_local": s.is_local,
                        "status": s.status,
                        "created_at": s.created_at,
                        "updated_at": s.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if servers.is_empty() {
                println!("{}", "No servers configured.".dimmed());
                return Ok(());
            }

            for s in &servers {
                let status_icon = match s.status.as_str() {
                    "connected" => "●".green().to_string(),
                    "error" => "●".red().to_string(),
                    _ => "●".yellow().to_string(),
                };
                println!(
                    "{} {} ({})",
                    status_icon,
                    s.name.cyan(),
                    format!("{}:{}", s.host, s.port).dimmed()
                );
            }
        }
    }

    Ok(())
}
