use anyhow::{Context, Result};
use clap::Subcommand;
use colored::Colorize;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum ConnectionCommand {
    /// List all connections
    Ls,

    /// Add a new connection
    Add {
        /// Server name
        #[arg(long, short = 'n')]
        name: String,

        /// Server address (host:port)
        #[arg(long, short = 'a', default_value = "127.0.0.1:50051")]
        address: String,

    /// User UUID for this server (required)
    #[arg(long, short = 'u')]
    user: String,
    },

    /// Delete a connection
    Delete {
        /// Connection name
        #[arg(value_name = "CONNECTION")]
        server: String,
    },

    /// Show connection status and user info
    Status {
        /// Connection name (default: local)
        #[arg(long, short = 's', default_value = "local")]
        connection: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerEntry {
    pub name: String,
    pub address: String,
    #[serde(default)]
    pub user: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServersFile {
    pub servers: Vec<ServerEntry>,
}

pub fn get_servers_file() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".zem")
        .join("connections.json")
}

pub fn load_servers() -> Result<ServersFile> {
    let path = get_servers_file();
    if !path.exists() {
        return Ok(ServersFile {
            servers: Vec::new(),
        });
    }
    let data = fs::read_to_string(&path).context("failed to read connections.json")?;
    let file: ServersFile = serde_json::from_str(&data).context("failed to parse connections.json")?;
    Ok(file)
}

pub fn save_servers(file: &ServersFile) -> Result<()> {
    let path = get_servers_file();
    let data = serde_json::to_string_pretty(file).context("failed to serialize servers")?;
    fs::write(&path, data).context("failed to write connections.json")?;
    Ok(())
}

pub fn add_server(
    name: &str,
    address: &str,
    user: &str,
) -> Result<ServerEntry> {
    let mut file = load_servers()?;
    if file.servers.iter().any(|s| s.name == name) {
        anyhow::bail!("connection '{}' already exists", name);
    }
    let server = ServerEntry {
        name: name.to_string(),
        address: address.to_string(),
        user: Some(user.to_string()),
    };
    file.servers.push(server.clone());
    save_servers(&file)?;
    Ok(server)
}

pub fn remove_server(name: &str) -> Result<ServerEntry> {
    let mut file = load_servers()?;
    let idx = file
        .servers
        .iter()
        .position(|s| s.name == name)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", name))?;
    let server = file.servers.remove(idx);
    save_servers(&file)?;
    Ok(server)
}

/// Get a server entry by name
pub fn get_server_by_name(name: &str) -> Option<ServerEntry> {
    let file = load_servers().ok()?;
    file.servers.into_iter().find(|s| s.name == name)
}

pub async fn run(cmd: ConnectionCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        ConnectionCommand::Ls => {
            let file = load_servers()?;
            if json {
                let items: Vec<serde_json::Value> = file
                    .servers
                    .iter()
                    .map(|s| {
                        serde_json::json!({
                            "name": s.name,
                            "address": s.address,
                            "user": s.user,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if file.servers.is_empty() {
                println!("{}", "No connections configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "ADDRESS"]);
            for s in &file.servers {
                table.add_row(vec![
                    s.name.clone(),
                    s.address.clone(),
                ]);
            }
            table.print();
        }

        ConnectionCommand::Add {
            name,
            address,
            user,
        } => {
            let server = add_server(&name, &address, &user)?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "name": server.name,
                        "address": server.address,
                        "user": server.user,
                    }))?
                );
                return Ok(());
            }
            println!(
                "{} Connection '{}' added",
                "✓".green().bold(),
                server.name.cyan()
            );
            println!("  Address: {}", server.address);
            println!("  User: {}", server.user.unwrap_or_default());
        }

        ConnectionCommand::Delete { server } => {
            let removed = remove_server(&server)?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!(
                "{} Connection '{}' removed",
                "✓".green().bold(),
                removed.name.cyan()
            );
        }

        ConnectionCommand::Status { connection } => {
            let file = load_servers()?;
            let server_entry = file.servers.iter().find(|s| s.name == connection);

            let user_info = if let Some(entry) = server_entry {
                let addr = format!("http://{}", entry.address);
                let mut headers = reqwest::header::HeaderMap::new();
                if let Some(ref uuid) = entry.user {
                    if let Ok(val) = uuid.parse() {
                        headers.insert("X-User-UUID", val);
                    }
                }
                match reqwest::Client::new()
                    .get(format!("{}/api/user/info", addr))
                    .headers(headers)
                    .timeout(std::time::Duration::from_secs(3))
                    .send()
                    .await
                {
                    Ok(resp) => {
                        if let Ok(body) = resp.json::<serde_json::Value>().await {
                            let data = &body["data"];
                            Some((
                                data["uuid"].as_str().unwrap_or("").to_string(),
                                data["username"].as_str().unwrap_or("unknown").to_string(),
                                data["role"].as_str().unwrap_or("").to_string(),
                            ))
                        } else {
                            None
                        }
                    }
                    Err(_) => None,
                }
            } else {
                None
            };

            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "connection": connection,
                        "user_id": user_info.as_ref().map(|(id, _, _)| id),
                        "username": user_info.as_ref().map(|(_, name, _)| name),
                        "role": user_info.as_ref().map(|(_, _, role)| role),
                    }))?
                );
                return Ok(());
            }

            println!("Connection: {}", connection.cyan());
            if let Some((id, name, role)) = user_info {
                println!("User:    {}", name);
                println!("ID:      {}", id);
                if !role.is_empty() {
                    println!("Role:    {}", role);
                }
            } else {
                println!("User:    {}", "not configured".dimmed());
            }
        }
    }

    Ok(())
}
