use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::resolver::resolve_workspace_id;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum PaneCommand {
    /// List panes in a workspace or tab
    Ls {
        /// Workspace ID or name (lists all panes across all tabs)
        #[arg(long, short = 'w')]
        workspace: Option<String>,

        /// Tab ID (lists panes in this tab only)
        #[arg(long, short = 't')]
        tab: Option<i32>,
    },

    /// Create a new pane
    Create {
        /// Tab ID
        #[arg(long, short = 't')]
        tab: i32,

        /// Pane kind (terminal, explorer, empty)
        #[arg(long, short = 'k', default_value = "terminal")]
        kind: String,

        /// Pane name
        #[arg(long, short = 'n')]
        name: String,

        /// Working directory
        #[arg(long, short = 'd')]
        cwd: Option<String>,

        /// Pane icon
        #[arg(long, short = 'i')]
        icon: Option<String>,

        /// Pane description
        #[arg(long, short = 'D')]
        description: Option<String>,

        /// Pane width
        #[arg(long, short = 'W')]
        width: f64,

        /// Pane height
        #[arg(long, short = 'H')]
        height: f64,

        /// Position in the pane list
        #[arg(long, short = 'p')]
        position: u32,

        /// Column index
        #[arg(long)]
        column_idx: u32,

        /// Row index within the column
        #[arg(long)]
        row_idx: u32,

        /// Extra metadata as JSON string
        #[arg(long, short = 'e')]
        extra: Option<String>,
    },

    /// Get pane details
    Get {
        /// Pane ID
        #[arg(value_name = "PID")]
        pane: i32,
    },

    /// Update a pane
    Update {
        /// Pane ID
        #[arg(value_name = "PID")]
        pane: i32,

        /// New name
        #[arg(long, short = 'n')]
        name: Option<String>,

        /// New working directory
        #[arg(long, short = 'd')]
        cwd: Option<String>,

        /// New status
        #[arg(long, short = 's')]
        status: Option<String>,

        /// New width
        #[arg(long, short = 'W')]
        width: Option<f64>,

        /// New height
        #[arg(long, short = 'H')]
        height: Option<f64>,

        /// New column index
        #[arg(long)]
        column_idx: Option<u32>,

        /// New row index
        #[arg(long)]
        row_idx: Option<u32>,

        /// New position
        #[arg(long, short = 'p')]
        position: Option<u32>,
    },

    /// Delete a pane
    Delete {
        /// Pane ID
        #[arg(value_name = "PID")]
        pane: i32,
    },

    /// Clone a pane
    Clone {
        /// Pane name to clone
        name: String,
    },
}

pub async fn run(cmd: PaneCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        PaneCommand::Ls { workspace, tab } => {
            let panes = if let Some(tab_id) = tab {
                client.list_panes_by_tab(tab_id).await?
            } else if let Some(ref ws_name) = workspace {
                let ws_id = resolve_workspace_id(client, ws_name).await?;
                client.list_panes(ws_id).await?
            } else {
                anyhow::bail!("either --workspace or --tab must be specified");
            };

            if json {
                let items: Vec<serde_json::Value> = panes
                    .iter()
                    .map(|p| serde_json::json!({
                        "id": p.id,
                        "tab_id": p.tab_id,
                        "kind": p.kind,
                        "name": p.name,
                        "icon": p.icon,
                        "description": p.description,
                        "cwd": p.cwd,
                        "status": p.status,
                        "width": p.width,
                        "height": p.height,
                        "position": p.position,
                        "column_idx": p.column_idx,
                        "row_idx": p.row_idx,
                        "collection": p.collection,
                        "extra": p.extra,
                        "created_at": p.created_at,
                        "updated_at": p.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if panes.is_empty() {
                println!("{}", "No panes.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "KIND", "NAME", "STATUS"]);
                for p in &panes {
                    let status = match p.status.as_str() {
                        "running" => "running".green().to_string(),
                        "error" => "error".red().to_string(),
                        "success" => "success".yellow().to_string(),
                        _ => "idle".dimmed().to_string(),
                    };
                    table.add_row(vec![
                        p.id.to_string(),
                        p.kind.clone(),
                        p.name.clone(),
                        status,
                    ]);
                }
                table.print();
        }

        PaneCommand::Create {
            tab,
            kind,
            name,
            cwd,
            icon,
            description,
            width,
            height,
            position,
            column_idx,
            row_idx,
            extra,
        } => {
            let pane = client
                .create_pane(
                    tab,
                    &kind,
                    &name,
                    cwd.as_deref(),
                    icon.as_deref(),
                    description.as_deref(),
                    Some(width),
                    Some(height),
                    Some(position),
                    Some(column_idx),
                    Some(row_idx),
                    extra.as_deref(),
                    None,
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": pane.id,
                    "tab_id": pane.tab_id,
                    "kind": pane.kind,
                    "name": pane.name,
                    "icon": pane.icon,
                    "description": pane.description,
                    "cwd": pane.cwd,
                    "status": pane.status,
                    "width": pane.width,
                    "height": pane.height,
                    "position": pane.position,
                    "column_idx": pane.column_idx,
                    "row_idx": pane.row_idx,
                    "collection": pane.collection,
                    "extra": pane.extra,
                    "created_at": pane.created_at,
                    "updated_at": pane.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Pane '{}' created (id: {}, kind: {})",
                "✓".green().bold(),
                pane.name.cyan(),
                pane.id.to_string().dimmed(),
                pane.kind.yellow()
            );
        }

        PaneCommand::Get { pane } => {
            let p = client.get_pane(pane).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": p.id,
                    "tab_id": p.tab_id,
                    "kind": p.kind,
                    "name": p.name,
                    "icon": p.icon,
                    "description": p.description,
                    "cwd": p.cwd,
                    "status": p.status,
                    "width": p.width,
                    "height": p.height,
                    "position": p.position,
                    "column_idx": p.column_idx,
                    "row_idx": p.row_idx,
                    "collection": p.collection,
                    "extra": p.extra,
                    "created_at": p.created_at,
                    "updated_at": p.updated_at,
                }))?);
                return Ok(());
            }
            println!("{}:          {}", "ID".bold(), p.id);
            println!("{}:         {}", "Tab".bold(), p.tab_id);
            println!("{}:        {}", "Kind".bold(), p.kind.yellow());
            println!("{}:        {}", "Name".bold(), p.name.cyan());
            println!("{}:        {}", "Icon".bold(), p.icon.unwrap_or_default());
            println!("{}: {}", "Description".bold(), p.description.unwrap_or_default());
            println!("{}:         {}", "CWD".bold(), p.cwd.unwrap_or_default());
            println!(
                "{}:      {}",
                "Status".bold(),
                match p.status.as_str() {
                    "running" => "running".green().to_string(),
                    "error" => "error".red().to_string(),
                    "success" => "success".yellow().to_string(),
                    _ => "idle".dimmed().to_string(),
                }
            );
            println!("{}:  {}", "Collection".bold(), p.collection.unwrap_or_default());
            println!("{}:    {}", "Position".bold(), p.position);
            println!("{}:  {}", "Column Idx".bold(), p.column_idx);
            println!("{}:     {}", "Row Idx".bold(), p.row_idx);
            if p.extra != "{}" && !p.extra.is_empty() {
                println!("{}:       {}", "Extra".bold(), p.extra);
            }
            println!("{}:     {}", "Created".bold(), p.created_at);
            println!("{}:     {}", "Updated".bold(), p.updated_at);
        }

        PaneCommand::Update {
            pane,
            name,
            cwd,
            status,
            width,
            height,
            column_idx,
            row_idx,
            position,
        } => {
            let p = client
                .update_pane(
                    pane,
                    name.as_deref(),
                    cwd.as_deref(),
                    status.as_deref(),
                    width,
                    height,
                    column_idx,
                    row_idx,
                    position,
                    None,
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": p.id,
                    "tab_id": p.tab_id,
                    "kind": p.kind,
                    "name": p.name,
                    "icon": p.icon,
                    "description": p.description,
                    "cwd": p.cwd,
                    "status": p.status,
                    "width": p.width,
                    "height": p.height,
                    "position": p.position,
                    "column_idx": p.column_idx,
                    "row_idx": p.row_idx,
                    "collection": p.collection,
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
            client.delete_pane(pane).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Pane deleted",
                "✓".green().bold()
            );
        }

        PaneCommand::Clone { name } => {
            let data_dir = super::get_data_dir(None);
            let db = crate::db::open_database(&data_dir.join("zem.db")).await?;
            let new_id = crate::commands::clone::clone_pane(&db, &name, None).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true, "pane_id": new_id}))?);
            } else {
                println!("{} Cloned pane '{}' as pane {}", "✓".green().bold(), name.cyan(), new_id.to_string().dimmed());
            }
        }
    }

    Ok(())
}
