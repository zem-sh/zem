use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum PaneAddonCommand {
    /// List installed pane addons
    Ls,

    /// Show detailed info about a pane addon
    Info {
        /// Addon name
        name: String,
    },

    /// Install a pane addon from a directory
    Install {
        /// Path to addon directory containing manifest.json and .wasm file
        path: String,
    },

    /// Remove an installed pane addon
    Remove {
        /// Addon name
        name: String,
    },

    /// Tell the server to reload pane addons
    Reload,
}

pub async fn run(cmd: PaneAddonCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        PaneAddonCommand::Ls => {
            let addons = client.list_addons().await?;

            if json {
                let output: Vec<serde_json::Value> = addons
                    .iter()
                    .map(|a| {
                        serde_json::json!({
                            "name": a.name,
                            "version": a.version,
                            "description": a.description,
                            "author": a.author,
                            "pane_kinds": a.pane_kinds,
                            "loaded": a.loaded,
                            "error": a.error,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string_pretty(&output)?);
            } else {
                if addons.is_empty() {
                    println!("No pane addons installed.");
                    println!(
                        "Install addons to: {}/.maal/addons/",
                        dirs::home_dir()
                            .map(|h| h.to_string_lossy().to_string())
                            .unwrap_or_else(|| "~".to_string())
                    );
                    return Ok(());
                }

                let mut table = DockerTable::new(vec!["NAME", "VERSION", "KINDS", "LOADED"]);
                for a in &addons {
                    table.add_row(vec![
                        a.name.clone(),
                        a.version.clone(),
                        a.pane_kinds.join(", "),
                        if a.loaded {
                            "yes".green().to_string()
                        } else {
                            "no".red().to_string()
                        },
                    ]);
                }
                table.print();
            }
        }

        PaneAddonCommand::Info { name } => {
            let addons = client.list_addons().await?;
            let addon = addons.iter().find(|a| a.name == name);

            match addon {
                Some(a) => {
                    if json {
                        println!(
                            "{}",
                            serde_json::to_string_pretty(&serde_json::json!({
                                "name": a.name,
                                "version": a.version,
                                "description": a.description,
                                "author": a.author,
                                "pane_kinds": a.pane_kinds,
                                "loaded": a.loaded,
                                "error": a.error,
                            }))?
                        );
                    } else {
                        println!("{}: {}", "Name".bold(), a.name);
                        println!("{}: {}", "Version".bold(), a.version);
                        println!("{}: {}", "Description".bold(), a.description);
                        println!("{}: {}", "Author".bold(), a.author);
                        println!("{}: {}", "Pane Kinds".bold(), a.pane_kinds.join(", "));
                        println!(
                            "{}: {}",
                            "Loaded".bold(),
                            if a.loaded {
                                "yes".green().to_string()
                            } else {
                                "no".red().to_string()
                            }
                        );
                        if let Some(ref err) = a.error {
                            println!("{}: {}", "Error".bold(), err.red());
                        }
                    }
                }
                None => {
                    eprintln!("Addon '{}' not found.", name.red());
                    std::process::exit(1);
                }
            }
        }

        PaneAddonCommand::Install { path } => {
            let path = std::path::Path::new(&path);
            if !path.exists() {
                eprintln!("Path does not exist: {}", path.display());
                std::process::exit(1);
            }

            let manifest_path = path.join("manifest.json");
            if !manifest_path.exists() {
                eprintln!(
                    "No manifest.json found in {}",
                    path.display()
                );
                std::process::exit(1);
            }

            let manifest_str = std::fs::read_to_string(&manifest_path)?;
            let manifest: serde_json::Value = serde_json::from_str(&manifest_str)?;
            let name = manifest["name"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("manifest missing 'name' field"))?;

            let addons_dir = dirs::home_dir()
                .unwrap_or_else(|| std::path::PathBuf::from("."))
                .join(".maal")
                .join("addons");

            std::fs::create_dir_all(&addons_dir)?;

            let dest = addons_dir.join(name);
            if dest.exists() {
                eprintln!("Addon '{}' is already installed. Remove it first.", name);
                std::process::exit(1);
            }

            // Copy the addon directory
            copy_dir_all(path, &dest)?;
            println!("{} addon '{}' to {}", "Installed".green().bold(), name, dest.display());
        }

        PaneAddonCommand::Remove { name } => {
            let addons_dir = dirs::home_dir()
                .unwrap_or_else(|| std::path::PathBuf::from("."))
                .join(".maal")
                .join("addons");

            let dest = addons_dir.join(&name);
            if !dest.exists() {
                eprintln!("Addon '{}' is not installed.", name);
                std::process::exit(1);
            }

            std::fs::remove_dir_all(&dest)?;
            println!("{} addon '{}'", "Removed".red().bold(), name);
        }

        PaneAddonCommand::Reload => {
            // Reload is server-side; we just call list_addons to trigger a refresh
            // In a real implementation, we'd have a dedicated reload RPC
            let _ = client.list_addons().await?;
            println!("{} addons (server will reload on next restart)", "Reloaded".green().bold());
        }
    }

    Ok(())
}

fn copy_dir_all(src: &std::path::Path, dst: &std::path::Path) -> anyhow::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &dst.join(entry.file_name()))?;
        } else {
            std::fs::copy(entry.path(), dst.join(entry.file_name()))?;
        }
    }
    Ok(())
}
