use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum WorkspaceCommand {
    /// Create a new workspace
    Create {
        name: String,
        /// Base directory for the workspace (optional)
        #[arg(long)]
        base_directory: Option<String>,
    },
    /// List all workspaces
    Ls,
    /// Get workspace info
    Get { id: i32 },
    /// Delete a workspace
    Delete { id: i32 },
    /// Rename a workspace
    Rename { id: i32, name: String },
    /// Set workspace base directory
    SetBaseDirectory {
        id: i32,
        /// Base directory path (use --clear to remove)
        #[arg(long)]
        directory: Option<String>,
        /// Clear the base directory
        #[arg(long)]
        clear: bool,
    },
    /// Lock a workspace
    Lock { id: i32 },
    /// Unlock a workspace
    Unlock { id: i32 },
    /// User management
    User {
        #[command(subcommand)]
        command: WorkspaceUserCommand,
    },
    /// Get or set workspace focus (focused project/tab/pane)
    Focus {
        #[command(subcommand)]
        command: WorkspaceFocusCommand,
    },
}

#[derive(Subcommand, Clone)]
pub enum WorkspaceUserCommand {
    /// List users in a workspace
    Ls {
        /// Workspace ID
        id: i32,
    },
    /// Add user to workspace
    Add {
        /// Workspace ID
        id: i32,
        /// User ID
        user_id: String,
        /// User role (owner, editor, viewer)
        role: String,
    },
    /// Remove user from workspace
    Rm {
        /// Workspace ID
        id: i32,
        /// User ID
        user_id: String,
    },
}

#[derive(Subcommand, Clone)]
pub enum WorkspaceFocusCommand {
    /// Show current focus state
    Get {
        /// Workspace ID (optional — picks first workspace if omitted)
        id: Option<i32>,
    },
    /// Set focus state on the server
    Set {
        /// Workspace ID (optional — picks first workspace if omitted)
        id: Option<i32>,
        /// Focus a project by ID or name
        #[arg(long, short = 'p')]
        project: Option<String>,
        /// Focus a tab by ID
        #[arg(long, short = 't')]
        tab: Option<i32>,
        /// Focus a pane by ID
        #[arg(long, short = 'a')]
        pane: Option<i32>,
    },
}

pub async fn run(cmd: WorkspaceCommand, json: bool) -> anyhow::Result<()> {
    let conn = crate::commands::connection::get_focused_connection();
    let (client, url) = api_client(&conn)?;

    match cmd {
        WorkspaceCommand::Ls => {
            let resp = client.get(format!("{}/api/workspace", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"]
                .as_array()
                .cloned()
                .unwrap_or_default();

            if json {
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if items.is_empty() {
                println!("{}", "No workspaces.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "OWNER"]);
            for s in &items {
                table.add_row(vec![
                    s["id"].to_string(),
                    s["name"].as_str().unwrap_or("").to_string(),
                    s["owner_user_id"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        WorkspaceCommand::Create {
            name,
            base_directory,
        } => {
            let resp = client
                .post(format!("{}/api/workspace", url))
                .json(&serde_json::json!({ "name": name, "base_directory": base_directory }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let s = &body["data"];
            println!(
                "{} Created workspace '{}' (id: {})",
                "✓".green().bold(),
                s["name"].as_str().unwrap_or("").cyan(),
                s["id"].to_string().dimmed()
            );
        }

        WorkspaceCommand::Get { id } => {
            let resp = client
                .get(format!("{}/api/workspace/{}", url, id))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let s = &body["data"];
            println!("Workspace: {}", s["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", s["id"]);
            println!("  Owner: {}", s["owner_user_id"].as_str().unwrap_or(""));
            println!("  Locked: {}", s["locked"]);
        }

        WorkspaceCommand::Delete { id } => {
            client
                .delete(format!("{}/api/workspace/{}", url, id))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Workspace deleted", "✓".green().bold());
        }

        WorkspaceCommand::Rename { id, name } => {
            client
                .put(format!("{}/api/workspace/{}/rename", url, id))
                .json(&serde_json::json!({ "name": name }))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!(
                "{} Workspace renamed to '{}'",
                "✓".green().bold(),
                name.cyan()
            );
        }

        WorkspaceCommand::SetBaseDirectory {
            id,
            directory,
            clear,
        } => {
            let base_directory = if clear { None } else { directory.clone() };
            client
                .put(format!("{}/api/workspace/{}/base-directory", url, id))
                .json(&serde_json::json!({ "base_directory": base_directory }))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            if clear {
                println!("{} Workspace base directory cleared", "✓".green().bold());
            } else {
                println!(
                    "{} Workspace base directory set to '{}'",
                    "✓".green().bold(),
                    directory.as_deref().unwrap_or("").cyan()
                );
            }
        }

        WorkspaceCommand::Lock { id } => {
            client
                .post(format!("{}/api/workspace/{}/lock", url, id))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Workspace locked", "✓".green().bold());
        }

        WorkspaceCommand::Unlock { id } => {
            client
                .post(format!("{}/api/workspace/{}/unlock", url, id))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Workspace unlocked", "✓".green().bold());
        }

        WorkspaceCommand::Focus { command } => {
            match command {
                WorkspaceFocusCommand::Get { id } => {
                    let ws_id = resolve_focus_workspace(id, &client, &url).await?;
                    let resp = client
                        .get(format!("{}/api/workspace/{}", url, ws_id))
                        .send()
                        .await?;
                    let body: serde_json::Value = resp.json().await?;
                    let ws = &body["data"];

                    // Persist for subsequent calls without --id.
                    crate::commands::connection::set_workspace_id(&conn, ws_id).ok();

                    if json {
                        let focus = serde_json::json!({
                            "workspace_id": ws_id,
                            "focused_project_id": ws["focused_project_id"],
                            "focused_tab_id": ws["focused_tab_id"],
                            "focused_pane_id": ws["focused_pane_id"],
                        });
                        println!("{}", serde_json::to_string(&focus)?);
                        return Ok(());
                    }

                    println!(
                        "Workspace '{}' focus:",
                        ws["name"].as_str().unwrap_or("").cyan()
                    );

                    if let Some(pid) = ws["focused_project_id"].as_i64() {
                        let name = resolve_name(&client, &url, "project", pid as i32).await;
                        println!(
                            "  Project: {} (id: {})",
                            name.cyan(),
                            pid.to_string().dimmed()
                        );
                    } else {
                        println!("  Project: {}", "none".dimmed());
                    }

                    if let Some(tid) = ws["focused_tab_id"].as_i64() {
                        let name = resolve_name(&client, &url, "tab", tid as i32).await;
                        println!(
                            "  Tab:     {} (id: {})",
                            name.cyan(),
                            tid.to_string().dimmed()
                        );
                    } else {
                        println!("  Tab:     {}", "none".dimmed());
                    }

                    if let Some(pane_id) = ws["focused_pane_id"].as_i64() {
                        let name = resolve_name(&client, &url, "pane", pane_id as i32).await;
                        println!(
                            "  Pane:    {} (id: {})",
                            name.cyan(),
                            pane_id.to_string().dimmed()
                        );
                    } else {
                        println!("  Pane:    {}", "none".dimmed());
                    }
                }

                WorkspaceFocusCommand::Set {
                    id,
                    project,
                    tab,
                    pane,
                } => {
                    let ws_id = resolve_focus_workspace(id, &client, &url).await?;
                    let mut body = serde_json::json!({});

                    if let Some(ref p) = project {
                        let pid = if let Ok(n) = p.parse::<i32>() {
                            n
                        } else {
                            crate::resolver::resolve_project_id(&client, &url, p).await?
                        };
                        body["focused_project_id"] = serde_json::json!(pid);
                    }
                    if let Some(t) = tab {
                        body["focused_tab_id"] = serde_json::json!(t);
                    }
                    if let Some(p) = pane {
                        body["focused_pane_id"] = serde_json::json!(p);
                    }

                    client
                        .put(format!("{}/api/workspace/{}/focus", url, ws_id))
                        .json(&body)
                        .send()
                        .await?;

                    crate::commands::connection::set_workspace_id(&conn, ws_id)?;

                    if json {
                        println!(
                            "{}",
                            serde_json::to_string(
                                &serde_json::json!({"ok": true, "workspace_id": ws_id})
                            )?
                        );
                        return Ok(());
                    }
                    println!(
                        "{} Focus updated (workspace {})",
                        "✓".green().bold(),
                        ws_id.to_string().dimmed()
                    );
                }
            }
        }

        WorkspaceCommand::User { command } => match command {
            WorkspaceUserCommand::Ls { id } => {
                let resp = client
                    .get(format!("{}/api/workspace/{}/users", url, id))
                    .send()
                    .await?;
                let body: serde_json::Value = resp.json().await?;
                let items = body["data"]["items"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();

                if json {
                    println!("{}", serde_json::to_string(&items)?);
                    return Ok(());
                }

                if items.is_empty() {
                    println!("{}", "No users in this workspace.".dimmed());
                    return Ok(());
                }

                let mut table = DockerTable::new(vec!["USER_ID", "ROLE"]);
                for u in &items {
                    table.add_row(vec![
                        u["user_id"].as_str().unwrap_or("").to_string(),
                        u["role"].as_str().unwrap_or("").to_string(),
                    ]);
                }
                table.print();
            }

            WorkspaceUserCommand::Add { id, user_id, role } => {
                client
                    .post(format!("{}/api/workspace/{}/users", url, id))
                    .json(&serde_json::json!({ "user_id": user_id, "role": role }))
                    .send()
                    .await?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string(&serde_json::json!({"ok": true}))?
                    );
                    return Ok(());
                }
                println!(
                    "{} Added user '{}' to workspace",
                    "✓".green().bold(),
                    user_id.cyan()
                );
            }

            WorkspaceUserCommand::Rm { id, user_id } => {
                client
                    .delete(format!("{}/api/workspace/{}/users/{}", url, id, user_id))
                    .send()
                    .await?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string(&serde_json::json!({"ok": true}))?
                    );
                    return Ok(());
                }
                println!(
                    "{} Removed user '{}' from workspace",
                    "✓".green().bold(),
                    user_id.cyan()
                );
            }
        },
    }

    Ok(())
}

/// Resolve which workspace to operate on.  If an explicit id is given use it;
/// otherwise use the locally-tracked workspace_id, falling back to the first
/// workspace from the server.
async fn resolve_focus_workspace(
    explicit: Option<i32>,
    client: &reqwest::Client,
    base_url: &str,
) -> anyhow::Result<i32> {
    if let Some(id) = explicit {
        return Ok(id);
    }

    let conn = crate::commands::connection::get_focused_connection();

    if let Some(id) = crate::commands::connection::get_workspace_id(&conn) {
        return Ok(id);
    }

    let resp = client
        .get(format!("{}/api/workspace", base_url))
        .send()
        .await?;
    let body: serde_json::Value = resp.json().await?;
    let items = body["data"]["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    let id = items
        .first()
        .and_then(|w| w["id"].as_i64().map(|v| v as i32))
        .ok_or_else(|| {
            anyhow::anyhow!(
                "no workspaces found — create one with 'zem workspace create <name>' or pass --id"
            )
        })?;

    // Remember for next time.
    crate::commands::connection::set_workspace_id(&conn, id).ok();

    Ok(id)
}

/// Fetch the display name for a project, tab, or pane by ID.
async fn resolve_name(client: &reqwest::Client, base_url: &str, kind: &str, id: i32) -> String {
    let endpoint = match kind {
        "project" => format!("{}/api/project/{}", base_url, id),
        "tab" => format!("{}/api/tab/{}", base_url, id),
        "pane" => format!("{}/api/pane/{}", base_url, id),
        _ => return id.to_string(),
    };

    match client.get(&endpoint).send().await {
        Ok(resp) => {
            if let Ok(body) = resp.json::<serde_json::Value>().await {
                body["data"]["name"]
                    .as_str()
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| id.to_string())
            } else {
                id.to_string()
            }
        }
        Err(_) => id.to_string(),
    }
}
