use anyhow::{Context, Result};
use clap::Subcommand;
use colored::Colorize;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum ConnectionCommand {
    /// List all servers
    Ls,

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
        port: u16,

        /// Mark as local server
        #[arg(long)]
        local: bool,

        /// User UUID for this server (required)
        #[arg(long)]
        user_uuid: String,
    },

    /// Remove a server
    Remove {
        /// Server name
        #[arg(value_name = "SERVER")]
        server: String,
    },

    /// Show server status and user info
    Status {
        /// Server name (default: local)
        #[arg(long, default_value = "local")]
        server: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerEntry {
    pub name: String,
    pub host: String,
    pub port: u16,
    pub is_local: bool,
    #[serde(default)]
    pub user_uuid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServersFile {
    pub servers: Vec<ServerEntry>,
}

pub fn get_home_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".maal")
}

pub fn get_servers_file() -> PathBuf {
    get_home_dir().join("servers.json")
}

pub fn load_servers() -> Result<ServersFile> {
    let path = get_servers_file();
    if !path.exists() {
        return Ok(ServersFile {
            servers: Vec::new(),
        });
    }
    let data = fs::read_to_string(&path).context("failed to read servers.json")?;
    let file: ServersFile = serde_json::from_str(&data).context("failed to parse servers.json")?;
    Ok(file)
}

pub fn save_servers(file: &ServersFile) -> Result<()> {
    let path = get_servers_file();
    let data = serde_json::to_string_pretty(file).context("failed to serialize servers")?;
    fs::write(&path, data).context("failed to write servers.json")?;
    Ok(())
}

pub fn add_server(
    name: &str,
    host: &str,
    port: u16,
    is_local: bool,
    user_uuid: &str,
) -> Result<ServerEntry> {
    let mut file = load_servers()?;
    if file.servers.iter().any(|s| s.name == name) {
        anyhow::bail!("server '{}' already exists", name);
    }
    // Auto-detect local if host is 127.0.0.1 or localhost
    let auto_local = host == "127.0.0.1" || host == "localhost";
    let server = ServerEntry {
        name: name.to_string(),
        host: host.to_string(),
        port,
        is_local: is_local || auto_local,
        user_uuid: Some(user_uuid.to_string()),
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
        .ok_or_else(|| anyhow::anyhow!("server '{}' not found", name))?;
    let server = file.servers.remove(idx);
    save_servers(&file)?;
    Ok(server)
}

/// Get the user UUID for a server by name
pub fn get_server_user_uuid(name: &str) -> Option<String> {
    let file = load_servers().ok()?;
    file.servers
        .iter()
        .find(|s| s.name == name)
        .and_then(|s| s.user_uuid.clone())
}

pub fn is_server_running() -> (bool, Option<u32>) {
    let pid_file = get_home_dir().join("server.pid");
    if !pid_file.exists() {
        return (false, None);
    }
    let data = match fs::read_to_string(&pid_file) {
        Ok(d) => d,
        Err(_) => return (false, None),
    };
    let pid: u32 = match data.trim().parse() {
        Ok(p) => p,
        Err(_) => return (false, None),
    };
    let running = unsafe { libc::kill(pid as i32, 0) == 0 };
    (running, if running { Some(pid) } else { None })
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
                            "host": s.host,
                            "port": s.port,
                            "is_local": s.is_local,
                            "user_uuid": s.user_uuid,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if file.servers.is_empty() {
                println!("{}", "No servers configured.".dimmed());
                return Ok(());
            }

            let (running, pid) = is_server_running();
            let status_str = if running {
                format!("running (PID: {})", pid.unwrap_or(0))
            } else {
                "stopped".to_string()
            };

            let mut table = DockerTable::new(vec!["NAME", "HOST", "PORT", "LOCAL", "STATUS"]);
            for s in &file.servers {
                let status = if s.is_local {
                    if running {
                        "running".green().to_string()
                    } else {
                        "stopped".red().to_string()
                    }
                } else {
                    "remote".yellow().to_string()
                };
                table.add_row(vec![
                    s.name.clone(),
                    s.host.clone(),
                    s.port.to_string(),
                    if s.is_local { "yes" } else { "no" }.to_string(),
                    status,
                ]);
            }
            table.print();
            if file.servers.iter().any(|s| s.is_local) {
                println!("\nLocal server: {}", status_str.dimmed());
            }
        }

        ConnectionCommand::Add {
            name,
            host,
            port,
            local,
            user_uuid,
        } => {
            let server = add_server(&name, &host, port, local, &user_uuid)?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "name": server.name,
                        "host": server.host,
                        "port": server.port,
                        "is_local": server.is_local,
                        "user_uuid": server.user_uuid,
                    }))?
                );
                return Ok(());
            }
            println!(
                "{} Server '{}' added",
                "✓".green().bold(),
                server.name.cyan()
            );
            println!("  User UUID: {}", server.user_uuid.unwrap_or_default());
        }

        ConnectionCommand::Remove { server } => {
            let removed = remove_server(&server)?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!(
                "{} Server '{}' removed",
                "✓".green().bold(),
                removed.name.cyan()
            );
        }

        ConnectionCommand::Status { server } => {
            let (running, pid) = is_server_running();

            // Get server info from config
            let file = load_servers()?;
            let server_entry = file.servers.iter().find(|s| s.name == server);

            let user_info = if let Some(entry) = server_entry {
                if let Some(ref uuid) = entry.user_uuid {
                    // Try to connect to server and get user info
                    let addr = format!("http://{}:{}", entry.host, entry.port);
                    match crate::client::GrpcClient::connect(&addr, uuid).await {
                        Ok(mut client) => match client.get_user_info(uuid).await {
                            Ok((_, username)) => Some((uuid.clone(), username)),
                            Err(_) => {
                                Some((uuid.clone(), "unknown (connection failed)".to_string()))
                            }
                        },
                        Err(_) => Some((uuid.clone(), "unknown (server unreachable)".to_string())),
                    }
                } else {
                    None
                }
            } else {
                None
            };

            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "server": server,
                        "running": running,
                        "pid": pid,
                        "user_id": user_info.as_ref().map(|(id, _)| id),
                        "username": user_info.as_ref().map(|(_, name)| name),
                    }))?
                );
                return Ok(());
            }

            println!("Server:  {}", server.cyan());
            if running {
                println!(
                    "Status:  {} (PID: {})",
                    "running".green().bold(),
                    pid.unwrap_or(0)
                );
            } else {
                println!("Status:  {}", "stopped".red().bold());
            }
            if let Some((id, name)) = user_info {
                println!("User:    {}", name);
                println!("ID:      {}", id);
            } else {
                println!("User:    {}", "not configured".dimmed());
            }
        }
    }

    Ok(())
}
