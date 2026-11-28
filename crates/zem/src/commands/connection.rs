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

        /// Accepted but inert: this configured a user UUID, which is no longer a
        /// credential. Kept so a script written against the old flag hears why
        /// instead of getting a clap usage dump.
        #[arg(long, short = 'u', hide = true)]
        user: Option<String>,

        /// Bearer token for a server reached over the network. Prefer
        /// `zem connection connect`, which obtains one by redeeming a pairing code.
        #[arg(long)]
        token: Option<String>,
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

    /// Pair with a server and store its credential
    Connect(super::connect::ConnectArgs),

    /// Show or set the focused connection
    Focus {
        #[command(subcommand)]
        command: super::focus::FocusCommand,
    },
}

/// One entry in `~/.zem/connections.json`.
///
/// There is deliberately no user/identity field. Identity is decided by the
/// server from the transport (`crate::api::trust`), so a stored id would be
/// either ignored or a liability — the earlier `user` field was a plain UUID
/// that the server accepted as proof of who you were.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerEntry {
    pub name: String,
    pub address: String,
    /// Bearer token for a server reached over the network. Only needed when the
    /// address is not this machine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    /// Locally-tracked workspace id for quick CLI access.
    #[serde(default)]
    pub workspace_id: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServersFile {
    /// Which connection the CLI is currently pointed at.  Defaults to
    /// "local" when absent.
    #[serde(default)]
    pub focused: Option<String>,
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
            focused: None,
            servers: Vec::new(),
        });
    }
    let data = fs::read_to_string(&path).context("failed to read connections.json")?;
    let file: ServersFile =
        serde_json::from_str(&data).context("failed to parse connections.json")?;
    Ok(file)
}

pub fn save_servers(file: &ServersFile) -> Result<()> {
    let path = get_servers_file();
    let data = serde_json::to_string_pretty(file).context("failed to serialize servers")?;
    fs::write(&path, data).context("failed to write connections.json")?;
    Ok(())
}

pub fn add_server(name: &str, address: &str, token: Option<&str>) -> Result<ServerEntry> {
    let mut file = load_servers()?;
    if file.servers.iter().any(|s| s.name == name) {
        anyhow::bail!("connection '{}' already exists", name);
    }
    let server = ServerEntry {
        name: name.to_string(),
        address: address.to_string(),
        token: token.map(str::to_string),
        workspace_id: None,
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

/// Read the locally-tracked workspace for a connection.
pub fn get_workspace_id(conn: &str) -> Option<i32> {
    get_server_by_name(conn)?.workspace_id
}

/// Write the locally-tracked workspace for a connection.
pub fn set_workspace_id(conn: &str, id: i32) -> Result<()> {
    let mut file = load_servers()?;
    let entry = file
        .servers
        .iter_mut()
        .find(|s| s.name == conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    entry.workspace_id = Some(id);
    save_servers(&file)
}

/// Return the currently-focused connection name.  Defaults to `"local"`.
pub fn get_focused_connection() -> String {
    load_servers()
        .ok()
        .and_then(|f| f.focused)
        .unwrap_or_else(|| "local".to_string())
}

/// Set the focused connection name.
pub fn set_focused_connection(name: &str) -> Result<()> {
    let mut file = load_servers()?;
    if !file.servers.iter().any(|s| s.name == name) {
        anyhow::bail!("connection '{}' not found", name);
    }
    file.focused = Some(name.to_string());
    save_servers(&file)
}

/// Whether an address refers to this machine, which is the whole of what makes
/// a connection credential-free.
///
/// Accepts `host:port`, a bare host, or a full URL. A tailnet name is *not*
/// loopback: it reaches the server through `tailscale serve`, which is a
/// different (and per-user) kind of trust.
pub fn is_loopback(address: &str) -> bool {
    let without_scheme = address
        .strip_prefix("http://")
        .or_else(|| address.strip_prefix("https://"))
        .unwrap_or(address);
    let authority = without_scheme
        .split(['/', '?'])
        .next()
        .unwrap_or(without_scheme);
    // Drop any userinfo, then the port.
    let host = authority
        .rsplit_once('@')
        .map(|(_, host)| host)
        .unwrap_or(authority);
    let host = if let Some(bracketed) = host.strip_prefix('[') {
        // `[::1]:50051` — the port follows the closing bracket.
        bracketed.split(']').next().unwrap_or(bracketed).to_string()
    } else if host.matches(':').count() == 1 {
        host.split(':').next().unwrap_or("").to_string()
    } else {
        // Either no port, or an unbracketed IPv6 literal, which keeps its colons.
        host.to_string()
    };
    matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1" | "[::1]")
}

/// `connections.json` stores `host:port`; a bare `ts.net` name may already carry
/// a scheme, and https must be preserved or the tailnet certificate is useless.
pub fn connect_url(address: &str) -> String {
    if address.starts_with("http://") || address.starts_with("https://") {
        return address.trim_end_matches('/').to_string();
    }
    let scheme = if address.ends_with(".ts.net") {
        "https"
    } else {
        "http"
    };
    format!("{scheme}://{address}")
}

/// Answer of `GET /api/auth/whoami`.
#[derive(Debug, Clone)]
pub struct WhoAmI {
    pub uuid: String,
    pub username: String,
    pub role: String,
    pub transport: String,
}

pub async fn run(cmd: ConnectionCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        // These two reach a server; the rest of this command group is purely
        // local bookkeeping of ~/.zem/connections.json.
        ConnectionCommand::Connect(inner) => {
            return super::connect::connect_run(inner, json).await
        }
        ConnectionCommand::Focus { command } => {
            return super::focus::run(command, json)
        }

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
                            "local": is_loopback(&s.address),
                            "token": s.token.as_deref().map(|_| "configured"),
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            let focused = file.focused.as_deref().unwrap_or("local");
            if file.servers.is_empty() {
                println!("{}", "No connections configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "ADDRESS", "ACCESS", ""]);
            for s in &file.servers {
                let marker = if s.name == focused {
                    "*".green().to_string()
                } else {
                    "".to_string()
                };
                let access = if s.token.is_some() {
                    "token".to_string()
                } else if is_loopback(&s.address) {
                    "local".to_string()
                } else {
                    "unpaired".to_string()
                };
                table.add_row(vec![
                    s.name.clone(),
                    s.address.clone(),
                    access,
                    marker,
                ]);
            }
            table.print();
        }

        ConnectionCommand::Add {
            name,
            address,
            user,
            token,
        } => {
            if user.is_some() {
                eprintln!(
                    "{} `--user` no longer configures anything: zem decides who you are from \
                     where the request comes from. Use `--token`, or `zem connection connect`.",
                    "!".yellow().bold()
                );
            }
            let server = add_server(&name, &address, token.as_deref())?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "name": server.name,
                        "address": server.address,
                        "token": server.token.as_deref().map(|_| "configured"),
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
            match &server.token {
                Some(_) => println!("  Credential: {}", "bearer token".green()),
                None if is_loopback(&server.address) => {
                    println!("  Credential: {}", "none (local server)".dimmed())
                }
                None => println!(
                    "  Credential: {}",
                    "none — pair with `zem connection connect`".yellow()
                ),
            }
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

            let whoami = if let Some(entry) = server_entry {
                let addr = connect_url(&entry.address);
                let mut headers = reqwest::header::HeaderMap::new();
                if let Some(token) = entry.token.as_deref() {
                    if let Ok(val) = format!("Bearer {token}").parse() {
                        headers.insert(reqwest::header::AUTHORIZATION, val);
                    }
                }
                match reqwest::Client::new()
                    .get(format!("{addr}/api/auth/whoami"))
                    .headers(headers)
                    .timeout(std::time::Duration::from_secs(3))
                    .send()
                    .await
                {
                    Ok(resp) if resp.status().is_success() => {
                        match resp.json::<serde_json::Value>().await {
                            Ok(body) => {
                                let data = &body["data"];
                                Some(WhoAmI {
                                    uuid: data["uuid"].as_str().unwrap_or("").to_string(),
                                    username: data["username"]
                                        .as_str()
                                        .unwrap_or("unknown")
                                        .to_string(),
                                    role: data["role"].as_str().unwrap_or("").to_string(),
                                    transport: data["transport"]
                                        .as_str()
                                        .unwrap_or("")
                                        .to_string(),
                                })
                            }
                            _ => None,
                        }
                    }
                    Ok(resp) => Some(WhoAmI {
                        uuid: String::new(),
                        username: format!("rejected with {}", resp.status()),
                        role: String::new(),
                        transport: String::new(),
                    }),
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
                        "address": server_entry.map(|e| e.address.clone()),
                        "reachable": whoami.is_some(),
                        "username": whoami.as_ref().map(|w| w.username.clone()),
                        "role": whoami.as_ref().map(|w| w.role.clone()),
                        "transport": whoami.as_ref().map(|w| w.transport.clone()),
                    }))?
                );
                return Ok(());
            }

            println!("Connection: {}", connection.cyan());
            if let Some(entry) = server_entry {
                println!("Address: {}", entry.address);
            }
            match whoami {
                Some(who) if !who.transport.is_empty() => {
                    println!("User:      {}", who.username);
                    println!("Role:      {}", who.role);
                    // The point of this line: it says *why* the caller has that
                    // role, so nobody has to configure an identity to find out.
                    println!(
                        "As:        {}",
                        match who.transport.as_str() {
                            "local" => "this machine (owner)".to_string(),
                            "tailnet" => "tailnet identity".to_string(),
                            other => format!("bearer token ({other})"),
                        }
                    );
                }
                Some(who) => println!("Server said: {}", who.username),
                None => println!(
                    "User:      {}",
                    if server_entry.is_some() {
                        "unreachable"
                    } else {
                        "not configured"
                    }
                    .dimmed()
                ),
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_is_recognised_in_every_stored_form() {
        for address in [
            "127.0.0.1:50051",
            "http://127.0.0.1:50051",
            "localhost:50051",
            "http://localhost:1420",
            "::1",
            "[::1]:50051",
            "http://127.0.0.1:50051/api",
        ] {
            assert!(is_loopback(address), "{address} should be local");
        }
    }

    #[test]
    fn anything_else_is_not_loopback() {
        for address in [
            "192.168.70.157:50051",
            "https://buildbox.tail1234.ts.net",
            "buildbox.tail1234.ts.net",
            "zem.example.com",
            "",
        ] {
            assert!(!is_loopback(address), "{address} should not be local");
        }
    }

    /// Files written before the redesign carry a `user` UUID. The field is gone,
    /// and serde ignores unknown keys by default (no `deny_unknown_fields` here),
    /// so an existing file must still load rather than break every CLI command.
    #[test]
    fn a_legacy_connections_file_with_a_user_field_still_parses() {
        let legacy = r#"{
            "focused": "local",
            "servers": [
                {
                    "name": "local",
                    "address": "127.0.0.1:50051",
                    "user": "cf8b8753-13eb-49bc-8dd2-8392a2946c28",
                    "workspace_id": null
                }
            ]
        }"#;
        let file: ServersFile = serde_json::from_str(legacy).expect("legacy file must parse");
        assert_eq!(file.focused.as_deref(), Some("local"));
        assert_eq!(file.servers[0].address, "127.0.0.1:50051");
        assert_eq!(file.servers[0].token, None);
    }

    #[test]
    fn a_written_entry_has_no_user_field_and_omits_an_absent_token() {
        let entry = ServerEntry {
            name: "local".to_string(),
            address: "127.0.0.1:50051".to_string(),
            token: None,
            workspace_id: None,
        };
        let json = serde_json::to_string(&entry).unwrap();
        assert!(!json.contains("user"), "must stop writing the dead field: {json}");
        assert!(!json.contains("token"), "an absent token should not be written: {json}");

        let entry = ServerEntry {
            token: Some("zem_abc".to_string()),
            ..entry
        };
        assert!(serde_json::to_string(&entry).unwrap().contains("zem_abc"));
    }

    #[test]
    fn connect_url_keeps_https_for_tailnet_names_and_defaults_otherwise() {
        assert_eq!(connect_url("buildbox.tail1234.ts.net"), "https://buildbox.tail1234.ts.net");
        assert_eq!(connect_url("127.0.0.1:50051"), "http://127.0.0.1:50051");
        // An explicit scheme is never rewritten.
        assert_eq!(connect_url("http://buildbox.tail1234.ts.net"), "http://buildbox.tail1234.ts.net");
        assert_eq!(connect_url("https://host:8443/"), "https://host:8443");
    }
}
