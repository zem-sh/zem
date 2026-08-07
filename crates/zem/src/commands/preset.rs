use anyhow::Context;
use clap::Subcommand;
use colored::Colorize;

use crate::addon_manager::AddonManager;
use crate::commands::get_data_dir;
use crate::db::Database;
use crate::preset;

async fn resolve_workspace_ids(db: &Database, names: &[String]) -> anyhow::Result<Vec<i32>> {
    let workspaces = db.list_workspaces().await?;
    let mut ids = Vec::new();
    for name in names {
        let ws = workspaces
            .iter()
            .find(|s| s.name == *name)
            .context(format!("workspace '{}' not found", name))?;
        ids.push(ws.id);
    }
    Ok(ids)
}

async fn resolve_project_ids(db: &Database, names: &[String]) -> anyhow::Result<Vec<i32>> {
    let projects = db.list_projects().await?;
    let mut ids = Vec::new();
    for name in names {
        let p = projects
            .iter()
            .find(|p| p.name == *name)
            .context(format!("project '{}' not found", name))?;
        ids.push(p.id);
    }
    Ok(ids)
}

async fn resolve_tab_ids(db: &Database, names: &[String]) -> anyhow::Result<Vec<i32>> {
    let all_projects = db.list_projects().await?;
    let mut all_tabs = Vec::new();
    for project in &all_projects {
        let tabs = db.list_tabs(project.id).await?;
        all_tabs.extend(tabs);
    }
    let mut ids = Vec::new();
    for name in names {
        let t = all_tabs
            .iter()
            .find(|t| t.name == *name)
            .context(format!("tab '{}' not found", name))?;
        ids.push(t.id);
    }
    Ok(ids)
}

async fn resolve_pane_ids(db: &Database, names: &[String]) -> anyhow::Result<Vec<i32>> {
    let all_projects = db.list_projects().await?;
    let mut all_panes = Vec::new();
    for project in &all_projects {
        let panes = db.list_panes(project.id).await?;
        all_panes.extend(panes);
    }
    let mut ids = Vec::new();
    for name in names {
        let p = all_panes
            .iter()
            .find(|p| p.name == *name)
            .context(format!("pane '{}' not found", name))?;
        ids.push(p.id);
    }
    Ok(ids)
}

#[derive(Subcommand, Clone)]
pub enum PresetCommand {
    /// Save a preset from existing workspaces, projects, tabs, or panes
    Save {
        /// Preset name
        name: String,

        /// Workspace name(s) to include
        #[arg(long = "workspace")]
        workspaces: Vec<String>,

        /// Project name(s) to include
        #[arg(long = "project")]
        projects: Vec<String>,

        /// Tab name(s) to include
        #[arg(long = "tab")]
        tabs: Vec<String>,

        /// Pane name(s) to include
        #[arg(long = "pane")]
        panes: Vec<String>,
    },

    /// Load a preset (creates new workspace)
    Load {
        /// Preset name or path to .toml file
        source: String,
    },

    /// List all presets
    Ls,

    /// Delete a preset
    Rm {
        /// Preset name
        name: String,
    },

    /// Export a preset to a file
    Export {
        /// Preset name
        name: String,

        /// Output file path
        #[arg(long, short)]
        output: String,
    },

    /// Import a preset from a file
    Import {
        /// Path to .toml file
        path: String,
    },
}

pub async fn run(cmd: PresetCommand, json: bool) -> anyhow::Result<()> {
    let data_dir = get_data_dir(None);
    let addon_manager = AddonManager::from_installed_manifests(&data_dir.join("addon"))?;

    match cmd {
        PresetCommand::Save {
            name,
            workspaces,
            projects,
            tabs,
            panes,
        } => {
            let db = crate::db::open_database(&data_dir.join("zem.db")).await?;

            let has_workspaces = !workspaces.is_empty();
            let has_projects = !projects.is_empty();
            let has_tabs = !tabs.is_empty();
            let has_panes = !panes.is_empty();

            if !has_workspaces && !has_projects && !has_tabs && !has_panes {
                eprintln!("Error: specify at least one --workspace, --project, --tab, or --pane");
                std::process::exit(1);
            }

            if has_workspaces {
                let ids = resolve_workspace_ids(&db, &workspaces).await?;
                let path = preset::save_workspace_preset(&db, &data_dir, &name, &ids).await?;
                if json {
                    println!(
                        "{}",
                        serde_json::json!({"ok": true, "path": path.to_string_lossy()})
                    );
                } else {
                    println!(
                        "{} Preset '{}' saved (workspaces: {})",
                        "✓".green().bold(),
                        name.cyan(),
                        workspaces.join(", ")
                    );
                }
            } else if has_projects {
                let ids = resolve_project_ids(&db, &projects).await?;
                let path = preset::save_project_preset(&db, &data_dir, &name, &ids).await?;
                if json {
                    println!(
                        "{}",
                        serde_json::json!({"ok": true, "path": path.to_string_lossy()})
                    );
                } else {
                    println!(
                        "{} Preset '{}' saved (projects: {})",
                        "✓".green().bold(),
                        name.cyan(),
                        projects.join(", ")
                    );
                }
            } else if has_tabs {
                let ids = resolve_tab_ids(&db, &tabs).await?;
                let path = preset::save_tab_preset(&db, &data_dir, &name, &ids).await?;
                if json {
                    println!(
                        "{}",
                        serde_json::json!({"ok": true, "path": path.to_string_lossy()})
                    );
                } else {
                    println!(
                        "{} Preset '{}' saved (tabs: {})",
                        "✓".green().bold(),
                        name.cyan(),
                        tabs.join(", ")
                    );
                }
            } else {
                let ids = resolve_pane_ids(&db, &panes).await?;
                let path = preset::save_panes_preset(&db, &data_dir, &name, &ids).await?;
                if json {
                    println!(
                        "{}",
                        serde_json::json!({"ok": true, "path": path.to_string_lossy()})
                    );
                } else {
                    println!(
                        "{} Preset '{}' saved (panes: {})",
                        "✓".green().bold(),
                        name.cyan(),
                        panes.join(", ")
                    );
                }
            }
        }

        PresetCommand::Load { source } => {
            let db = crate::db::open_database(&data_dir.join("zem.db")).await?;

            let p = std::path::Path::new(&source);
            let loaded_preset = if p.exists() && p.extension().map(|e| e == "toml").unwrap_or(false)
            {
                preset::read_preset_file(p)?
            } else {
                preset::load_preset_file(&data_dir, &source)?
            };

            let workspace_id = preset::load_preset(&db, &addon_manager, &loaded_preset).await?;

            if json {
                println!(
                    "{}",
                    serde_json::json!({"ok": true, "workspace_id": workspace_id})
                );
            } else {
                println!(
                    "{} Preset loaded as workspace {}",
                    "✓".green().bold(),
                    workspace_id.to_string().dimmed()
                );
            }
        }

        PresetCommand::Ls => {
            let names = preset::list_presets(&data_dir)?;
            if json {
                println!("{}", serde_json::to_string(&names)?);
            } else if names.is_empty() {
                println!("{}", "No presets found.".dimmed());
            } else {
                for name in &names {
                    println!("{}", name);
                }
            }
        }

        PresetCommand::Rm { name } => {
            preset::delete_preset(&data_dir, &name)?;
            if json {
                println!("{}", serde_json::json!({"ok": true}));
            } else {
                println!("{} Preset '{}' deleted", "✓".green().bold(), name.cyan());
            }
        }

        PresetCommand::Export { name, output } => {
            let loaded = preset::load_preset_file(&data_dir, &name)?;
            let content = toml::to_string_pretty(&loaded)?;
            std::fs::write(&output, content)?;
            if json {
                println!("{}", serde_json::json!({"ok": true, "path": output}));
            } else {
                println!(
                    "{} Preset '{}' exported to {}",
                    "✓".green().bold(),
                    name.cyan(),
                    output
                );
            }
        }

        PresetCommand::Import { path } => {
            let loaded = preset::read_preset_file(std::path::Path::new(&path))?;
            let db = crate::db::open_database(&data_dir.join("zem.db")).await?;
            let workspace_id = preset::load_preset(&db, &addon_manager, &loaded).await?;
            if json {
                println!(
                    "{}",
                    serde_json::json!({"ok": true, "workspace_id": workspace_id})
                );
            } else {
                println!(
                    "{} Preset imported and loaded as workspace {}",
                    "✓".green().bold(),
                    workspace_id.to_string().dimmed()
                );
            }
        }
    }

    Ok(())
}
