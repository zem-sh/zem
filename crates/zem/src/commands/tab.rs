use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::{base_url, resolve_workspace_id};

#[derive(Subcommand, Clone)]
pub enum TabCommand {
    /// List tabs in a workspace
    Ls {
        #[arg(long, short = 'w')]
        workspace: String,
    },

    /// Create a new tab
    Create {
        #[arg(long, short = 'w')]
        workspace: String,
        #[arg(long, short = 'n')]
        name: String,
        #[arg(long, short = 'i')]
        icon: Option<String>,
    },

    /// Update a tab
    Update {
        #[arg(value_name = "TID")]
        tab: i32,
        #[arg(long, short = 'n')]
        name: Option<String>,
        #[arg(long, short = 'i')]
        icon: Option<String>,
        #[arg(long, short = 'p')]
        position: Option<u32>,
        #[arg(long)]
        pinned: Option<bool>,
    },

    /// Delete a tab
    Delete {
        #[arg(value_name = "TID")]
        tab: i32,
    },

    /// Clone a tab with all its panes
    Clone {
        /// Tab name to clone
        name: String,
    },
}

pub async fn run(cmd: TabCommand, json: bool) -> anyhow::Result<()> {
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        TabCommand::Ls { workspace } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let resp = client.get(format!("{}/api/tabs/by-workspace/{}", url, ws_id)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

            if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

            if items.is_empty() {
                println!("{}", "No tabs in this workspace.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "POSITION"]);
            for t in &items {
                table.add_row(vec![
                    t["id"].to_string(),
                    t["name"].as_str().unwrap_or("").to_string(),
                    t["position"].to_string(),
                ]);
            }
            table.print();
        }

        TabCommand::Create { workspace, name, icon } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let resp = client.post(format!("{}/api/tabs", url))
                .json(&serde_json::json!({ "workspace_id": ws_id, "name": name, "icon": icon }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let tab = &body["data"];
            println!("{} Tab '{}' created (id: {})", "✓".green().bold(),
                tab["name"].as_str().unwrap_or("").cyan(), tab["id"].to_string().dimmed());
        }

        TabCommand::Update { tab, name, icon, position, pinned } => {
            let resp = client.put(format!("{}/api/tabs/{}", url, tab))
                .json(&serde_json::json!({ "name": name, "icon": icon, "position": position, "pinned": pinned }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            println!("{} Tab updated", "✓".green().bold());
        }

        TabCommand::Delete { tab } => {
            client.delete(format!("{}/api/tabs/{}", url, tab)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Tab deleted", "✓".green().bold());
        }

        TabCommand::Clone { name } => {
            let data_dir = super::get_data_dir(None);
            let db = crate::db::open_database(&data_dir.join("zem.db")).await?;
            let new_id = crate::commands::clone::clone_tab(&db, &name, None).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true, "tab_id": new_id}))?);
            } else {
                println!("{} Cloned tab '{}' as tab {}", "✓".green().bold(), name.cyan(), new_id.to_string().dimmed());
            }
        }
    }

    Ok(())
}
