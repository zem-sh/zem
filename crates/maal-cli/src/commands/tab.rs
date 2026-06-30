use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum TabCommand {
    /// List tabs in a workspace
    Ls {
        /// Workspace ID
        #[arg(long, short = 'w')]
        workspace: i32,
    },

    /// Create a new tab
    Create {
        /// Workspace ID
        #[arg(long, short = 'w')]
        workspace: i32,

        /// Tab name
        #[arg(long, short = 'n')]
        name: String,

        /// Tab icon
        #[arg(long, short = 'i')]
        icon: Option<String>,
    },

    /// Update a tab
    Update {
        /// Tab ID
        #[arg(value_name = "TID")]
        tab: i32,

        /// New name
        #[arg(long, short = 'n')]
        name: Option<String>,

        /// New icon
        #[arg(long, short = 'i')]
        icon: Option<String>,

        /// New position
        #[arg(long, short = 'p')]
        position: Option<u32>,

        /// Pin or unpin the tab
        #[arg(long)]
        pinned: Option<bool>,
    },

    /// Delete a tab
    Delete {
        /// Tab ID
        #[arg(value_name = "TID")]
        tab: i32,
    },
}

pub async fn run(cmd: TabCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        TabCommand::Ls { workspace } => {
            let tabs = client.list_tabs(workspace).await?;

            if json {
                let items: Vec<serde_json::Value> = tabs
                    .iter()
                    .map(|t| serde_json::json!({
                        "id": t.id,
                        "workspace_id": t.workspace_id,
                        "name": t.name,
                        "icon": t.icon,
                        "pinned": t.pinned,
                        "position": t.position,
                        "created_at": t.created_at,
                        "updated_at": t.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if tabs.is_empty() {
                println!("{}", "No tabs in this workspace.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "POSITION"]);
            for t in &tabs {
                table.add_row(vec![
                    t.id.to_string(),
                    t.name.clone(),
                    t.position.to_string(),
                ]);
            }
            table.print();
        }

        TabCommand::Create { workspace, name, icon } => {
            let tab = client.create_tab(workspace, &name, icon.as_deref()).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": tab.id,
                    "workspace_id": tab.workspace_id,
                    "name": tab.name,
                    "icon": tab.icon,
                    "pinned": tab.pinned,
                    "position": tab.position,
                    "created_at": tab.created_at,
                    "updated_at": tab.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Tab '{}' created (id: {})",
                "✓".green().bold(),
                tab.name.cyan(),
                tab.id.to_string().dimmed(),
            );
        }

        TabCommand::Update { tab, name, icon, position, pinned } => {
            let t = client.update_tab(tab, name.as_deref(), icon.as_deref(), position, pinned).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": t.id,
                    "workspace_id": t.workspace_id,
                    "name": t.name,
                    "icon": t.icon,
                    "pinned": t.pinned,
                    "position": t.position,
                    "created_at": t.created_at,
                    "updated_at": t.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Tab '{}' updated",
                "✓".green().bold(),
                t.name.cyan()
            );
        }

        TabCommand::Delete { tab } => {
            client.delete_tab(tab).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Tab deleted",
                "✓".green().bold()
            );
        }
    }

    Ok(())
}
