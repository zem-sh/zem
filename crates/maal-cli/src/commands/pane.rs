use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum PaneCommand {
    /// List panes in a workspace
    Ls {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Workspace UUID
        #[arg(long)]
        workspace: String,
    },

    /// Create a new pane
    Create {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Workspace UUID
        #[arg(long)]
        workspace: String,

        /// Pane kind (terminal, explorer, empty)
        #[arg(long, default_value = "terminal")]
        kind: String,

        /// Pane name
        #[arg(long)]
        name: String,

        /// Working directory
        #[arg(long)]
        cwd: Option<String>,

        /// Pane icon
        #[arg(long)]
        icon: Option<String>,

        /// Pane description
        #[arg(long)]
        description: Option<String>,

        /// Pane width
        #[arg(long)]
        width: f64,

        /// Pane height
        #[arg(long)]
        height: f64,

        /// Position in the pane list
        #[arg(long)]
        position: u32,

        /// Tile index
        #[arg(long)]
        tile_index: u32,

        /// Pane index within the tile
        #[arg(long)]
        pane_index: u32,

        /// Extra metadata as JSON string
        #[arg(long)]
        extra: Option<String>,
    },

    /// Get pane details
    Get {
        /// Pane UUID
        #[arg(value_name = "PUUID")]
        pane: String,
    },

    /// Get the currently focused pane
    Current,

    /// Update a pane
    Update {
        /// Pane UUID
        #[arg(value_name = "PUUID")]
        pane: String,

        /// New name
        #[arg(long)]
        name: Option<String>,

        /// New working directory
        #[arg(long)]
        cwd: Option<String>,

        /// New status
        #[arg(long)]
        status: Option<String>,

        /// New width
        #[arg(long)]
        width: Option<f64>,

        /// New height
        #[arg(long)]
        height: Option<f64>,

        /// New tile index
        #[arg(long)]
        tile_index: Option<u32>,

        /// New pane index
        #[arg(long)]
        pane_index: Option<u32>,

        /// New position
        #[arg(long)]
        position: Option<u32>,
    },

    /// Delete a pane
    Delete {
        /// Pane UUID
        #[arg(value_name = "PUUID")]
        pane: String,
    },

    /// List available addon commands for a pane
    GetCommands {
        /// Pane UUID
        #[arg(value_name = "PUUID")]
        pane: String,
    },

    /// Execute an addon command on a pane
    RunCommand {
        /// Pane UUID
        #[arg(value_name = "PUUID")]
        pane: String,

        /// Command name to execute
        command: String,

        /// Parameters as JSON string
        #[arg(long, default_value = "{}")]
        params: String,
    },
}

async fn resolve_server_uuid(client: &mut GrpcClient, name_or_uuid: &str) -> anyhow::Result<String> {
    if name_or_uuid == "local" {
        let servers = client.list_servers().await?;
        return servers
            .iter()
            .find(|s| s.is_local)
            .map(|s| s.uuid.clone())
            .ok_or_else(|| anyhow::anyhow!("no local server found"));
    }

    let servers = client.list_servers().await?;
    servers
        .iter()
        .find(|s| s.name == name_or_uuid || s.uuid == name_or_uuid)
        .map(|s| s.uuid.clone())
        .ok_or_else(|| anyhow::anyhow!("server '{}' not found", name_or_uuid))
}

pub async fn run(cmd: PaneCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        PaneCommand::Ls { server: _, workspace } => {
            let panes = client.list_panes(&workspace).await?;

            if json {
                let items: Vec<serde_json::Value> = panes
                    .iter()
                    .map(|p| serde_json::json!({
                        "id": p.uuid,
                        "kind": p.kind,
                        "name": p.name,
                        "icon": p.icon,
                        "description": p.description,
                        "cwd": p.cwd,
                        "status": p.status,
                        "width": p.width,
                        "height": p.height,
                        "position": p.position,
                        "tile_index": p.tile_index,
                        "pane_index": p.pane_index,
                        "extra": p.extra,
                        "created_at": p.created_at,
                        "updated_at": p.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if panes.is_empty() {
                println!("{}", "No panes in this workspace.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "KIND", "NAME", "STATUS"]);
                for p in &panes {
                    let status = match p.status.as_str() {
                        "running" => "running".green().to_string(),
                        "error" => "error".red().to_string(),
                        "exited" => "exited".yellow().to_string(),
                        _ => "idle".dimmed().to_string(),
                    };
                    table.add_row(vec![
                        p.uuid.clone(),
                        p.kind.clone(),
                        p.name.clone(),
                        status,
                    ]);
                }
                table.print();
        }

        PaneCommand::Create {
            server: _,
            workspace,
            kind,
            name,
            cwd,
            icon,
            description,
            width,
            height,
            position,
            tile_index,
            pane_index,
            extra,
        } => {
            let pane = client
                .create_pane(
                    &workspace,
                    &kind,
                    &name,
                    cwd.as_deref(),
                    icon.as_deref(),
                    description.as_deref(),
                    Some(width),
                    Some(height),
                    Some(position),
                    Some(tile_index),
                    Some(pane_index),
                    extra.as_deref(),
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": pane.uuid,
                    "workspace_uuid": pane.workspace_uuid,
                    "kind": pane.kind,
                    "name": pane.name,
                    "icon": pane.icon,
                    "description": pane.description,
                    "cwd": pane.cwd,
                    "status": pane.status,
                    "width": pane.width,
                    "height": pane.height,
                    "position": pane.position,
                    "tile_index": pane.tile_index,
                    "pane_index": pane.pane_index,
                    "extra": pane.extra,
                    "created_at": pane.created_at,
                    "updated_at": pane.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Pane '{}' created (uuid: {}, kind: {})",
                "✓".green().bold(),
                pane.name.cyan(),
                pane.uuid.dimmed(),
                pane.kind.yellow()
            );
        }

        PaneCommand::Get { pane } => {
            let p = client.get_pane(&pane).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": p.uuid,
                    "workspace_uuid": p.workspace_uuid,
                    "kind": p.kind,
                    "name": p.name,
                    "icon": p.icon,
                    "description": p.description,
                    "cwd": p.cwd,
                    "status": p.status,
                    "width": p.width,
                    "height": p.height,
                    "position": p.position,
                    "tile_index": p.tile_index,
                    "pane_index": p.pane_index,
                    "extra": p.extra,
                    "created_at": p.created_at,
                    "updated_at": p.updated_at,
                }))?);
                return Ok(());
            }
            println!("UUID:        {}", p.uuid);
            println!("Workspace:   {}", p.workspace_uuid);
            println!("Kind:        {}", p.kind.yellow());
            println!("Name:        {}", p.name.cyan());
            println!("Icon:        {}", p.icon.unwrap_or_default());
            println!("Description: {}", p.description.unwrap_or_default());
            println!("CWD:         {}", p.cwd.unwrap_or_default());
            println!(
                "Status:      {}",
                match p.status.as_str() {
                    "running" => "running".green().to_string(),
                    "error" => "error".red().to_string(),
                    "exited" => "exited".yellow().to_string(),
                    _ => "idle".dimmed().to_string(),
                }
            );
            println!("Position:    {}", p.position);
            println!("Tile Index:  {}", p.tile_index);
            println!("Pane Index:  {}", p.pane_index);
            if p.extra != "{}" && !p.extra.is_empty() {
                println!("Extra:       {}", p.extra);
            }
            println!("Created:     {}", p.created_at);
            println!("Updated:     {}", p.updated_at);
        }

        PaneCommand::Current => {
            println!(
                "{}",
                "Current pane tracking not yet implemented. Use 'maal pane get <uuid>'.".dimmed()
            );
        }

        PaneCommand::Update {
            pane,
            name,
            cwd,
            status,
            width,
            height,
            tile_index,
            pane_index,
            position,
        } => {
            let p = client
                .update_pane(
                    &pane,
                    name.as_deref(),
                    cwd.as_deref(),
                    status.as_deref(),
                    width,
                    height,
                    tile_index,
                    pane_index,
                    position,
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": p.uuid,
                    "workspace_uuid": p.workspace_uuid,
                    "kind": p.kind,
                    "name": p.name,
                    "icon": p.icon,
                    "description": p.description,
                    "cwd": p.cwd,
                    "status": p.status,
                    "width": p.width,
                    "height": p.height,
                    "position": p.position,
                    "tile_index": p.tile_index,
                    "pane_index": p.pane_index,
                    "extra": p.extra,
                    "created_at": p.created_at,
                    "updated_at": p.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Pane '{}' updated",
                "✓".green().bold(),
                p.name.cyan()
            );
        }

        PaneCommand::Delete { pane } => {
            client.delete_pane(&pane).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Pane deleted",
                "✓".green().bold()
            );
        }

        PaneCommand::GetCommands { pane } => {
            let commands = client.pane_addon_commands(&pane).await?;

            if json {
                let items: Vec<serde_json::Value> = commands
                    .iter()
                    .map(|c| {
                        let params: serde_json::Value = c
                            .parameters
                            .iter()
                            .map(|p| {
                                serde_json::json!({
                                    "name": p.name,
                                    "type": p.r#type,
                                    "description": p.description,
                                    "optional": p.optional,
                                })
                            })
                            .collect();
                        serde_json::json!({
                            "name": c.name,
                            "description": c.description,
                            "addon_name": c.addon_name,
                            "parameters": params,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string_pretty(&items)?);
                return Ok(());
            }

            if commands.is_empty() {
                println!("{}", "No addon commands available for this pane.".dimmed());
                return Ok(());
            }

            println!("{}", "Available addon commands:".bold());
            for cmd in &commands {
                println!(
                    "  {} ({}) - {}",
                    cmd.name.cyan(),
                    cmd.addon_name.yellow(),
                    cmd.description
                );
                if !cmd.parameters.is_empty() {
                    for p in &cmd.parameters {
                        let optional = if p.optional { " (optional)" } else { "" };
                        println!(
                            "    {} {}{} - {}",
                            p.name.dimmed(),
                            p.r#type.dimmed(),
                            optional,
                            p.description
                        );
                    }
                }
            }
        }

        PaneCommand::RunCommand {
            pane,
            command,
            params,
        } => {
            let (success, data, error) = client.run_addon_command(&pane, &command, &params).await?;

            if json {
                let output = serde_json::json!({
                    "success": success,
                    "data": serde_json::from_str::<serde_json::Value>(&data).unwrap_or(serde_json::Value::String(data.clone())),
                    "error": error,
                });
                println!("{}", serde_json::to_string_pretty(&output)?);
                return Ok(());
            }

            if success {
                println!("{} Command '{}' executed successfully", "✓".green().bold(), command.cyan());
                if !data.is_empty() && data != "{}" {
                    let parsed: serde_json::Value = serde_json::from_str(&data)?;
                    println!("{}", serde_json::to_string_pretty(&parsed)?);
                }
            } else {
                eprintln!(
                    "{} Command '{}' failed: {}",
                    "✗".red().bold(),
                    command.cyan(),
                    error.unwrap_or_else(|| "unknown error".to_string()).red()
                );
                std::process::exit(1);
            }
        }
    }

    Ok(())
}
