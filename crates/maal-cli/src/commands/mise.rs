use clap::Subcommand;
use std::process::Stdio;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum MiseCommand {
    /// Bootstrap and install mise on this machine
    Setup {
        /// Install latest stable version instead of from mise.run
        #[arg(long)]
        stable: bool,
    },

    /// List installed dev tools
    Tools {
        /// Working directory to list tools for
        #[arg(long)]
        cwd: Option<String>,
    },

    /// List available versions of a tool
    Remote {
        /// Tool name (e.g. node, python)
        tool_name: Option<String>,
    },

    /// Install a dev tool
    Install {
        /// Tool name (e.g. node, python)
        name: String,
        /// Version to install (e.g. 22, 3.12)
        #[arg(short, long)]
        version: Option<String>,
    },

    /// Uninstall a dev tool
    Uninstall {
        /// Tool name
        name: String,
        /// Version to uninstall
        version: String,
    },

    /// Install all tools defined in config
    InstallAll {
        /// Working directory with mise config
        #[arg(long)]
        cwd: Option<String>,
    },

    /// List mise tasks
    Tasks {
        /// Working directory to list tasks for
        #[arg(long)]
        cwd: Option<String>,
    },

    /// Run a mise task (streams output)
    Run {
        /// Task name
        task_name: String,
        /// Working directory
        #[arg(long)]
        cwd: Option<String>,
    },

    /// Show resolved environment variables
    Env {
        /// Working directory
        #[arg(long)]
        cwd: Option<String>,
    },

    /// Trust a mise config file
    Trust {
        /// Path to config file
        path: String,
    },
}

pub async fn run(cmd: MiseCommand, conn: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        MiseCommand::Setup { stable } => {
            run_setup(stable).await
        }

        MiseCommand::Tools { cwd } => {
            let tools = conn.list_mise_tools(cwd.as_deref()).await?;
            if json {
                let items: Vec<serde_json::Value> = tools
                    .iter()
                    .map(|t| serde_json::json!({
                        "name": t.name,
                        "version": t.version,
                        "installed": t.installed,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if tools.is_empty() {
                println!("No tools installed");
            } else {
                println!("{:<20} {:<15} {:<10}", "TOOL", "VERSION", "INSTALLED");
                println!("{}", "-".repeat(50));
                for t in &tools {
                    println!(
                        "{:<20} {:<15} {:<10}",
                        t.name,
                        t.version,
                        if t.installed { "yes" } else { "no" }
                    );
                }
            }
            Ok(())
        }

        MiseCommand::Remote { tool_name } => {
            let versions = conn.list_mise_remote(tool_name.as_deref()).await?;
            if json {
                println!("{}", serde_json::to_string(&versions)?);
                return Ok(());
            }
            if versions.is_empty() {
                println!("No versions found");
            } else {
                for v in &versions {
                    println!("{v}");
                }
            }
            Ok(())
        }

        MiseCommand::Install { name, version } => {
            let ver_display = version.as_deref().unwrap_or("latest");
            conn.install_mise_tool(&name, version.as_deref()).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true, "name": name, "version": ver_display}))?);
                return Ok(());
            }
            println!("Installing {name}@{ver_display}...");
            println!("Done");
            Ok(())
        }

        MiseCommand::Uninstall { name, version } => {
            conn.uninstall_mise_tool(&name, &version).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!("Uninstalling {name}@{version}...");
            println!("Done");
            Ok(())
        }

        MiseCommand::InstallAll { cwd } => {
            conn.install_mise_all(cwd.as_deref()).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!("Installing all tools...");
            println!("Done");
            Ok(())
        }

        MiseCommand::Tasks { cwd } => {
            let tasks = conn.list_mise_tasks(cwd.as_deref()).await?;
            if json {
                let items: Vec<serde_json::Value> = tasks
                    .iter()
                    .map(|t| serde_json::json!({
                        "name": t.name,
                        "description": t.description,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if tasks.is_empty() {
                println!("No tasks found");
            } else {
                println!("{:<20} {}", "TASK", "DESCRIPTION");
                println!("{}", "-".repeat(60));
                for t in &tasks {
                    println!("{:<20} {}", t.name, t.description);
                }
            }
            Ok(())
        }

        MiseCommand::Run { task_name, cwd } => {
            use futures_util::StreamExt;
            let mut stream = conn.run_mise_task(&task_name, cwd.as_deref()).await?;

            while let Some(result) = stream.next().await {
                match result {
                    Ok(output) => print!("{}", output.line),
                    Err(e) => eprintln!("Error: {e}"),
                }
            }
            Ok(())
        }

        MiseCommand::Env { cwd } => {
            let env = conn.resolve_mise_env(cwd.as_deref()).await?;
            if json {
                println!("{}", serde_json::to_string(&env)?);
                return Ok(());
            }
            if env.is_empty() {
                println!("No environment variables set");
            } else {
                for (k, v) in &env {
                    println!("{k}={v}");
                }
            }
            Ok(())
        }

        MiseCommand::Trust { path } => {
            conn.trust_mise_config(&path).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true, "path": path}))?);
                return Ok(());
            }
            println!("Trusted config: {path}");
            Ok(())
        }
    }
}

pub async fn run_setup(stable: bool) -> anyhow::Result<()> {
    // Check if mise is already installed
    if tokio::process::Command::new("mise")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await
        .is_ok()
    {
        println!("mise is already installed");
        let output = tokio::process::Command::new("mise")
            .arg("--version")
            .output()
            .await?;
        println!("{}", String::from_utf8_lossy(&output.stdout).trim());
        return Ok(());
    }

    println!("Installing mise...");

    if stable {
        // Install from GitHub releases
        println!("Downloading latest stable release...");
        let output = tokio::process::Command::new("sh")
            .arg("-c")
            .arg("curl -fsSL https://mise.run | MISE_INSTALL_PATH=$HOME/.local/bin/mise sh")
            .stdout(Stdio::inherit())
            .stderr(Stdio::inherit())
            .output()
            .await?;

        if !output.status.success() {
            anyhow::bail!("Failed to install mise");
        }
    } else {
        // Standard install via mise.run
        let output = tokio::process::Command::new("sh")
            .arg("-c")
            .arg("curl -fsSL https://mise.run | sh")
            .stdout(Stdio::inherit())
            .stderr(Stdio::inherit())
            .output()
            .await?;

        if !output.status.success() {
            anyhow::bail!("Failed to install mise");
        }
    }

    // Verify installation
    let output = tokio::process::Command::new("mise")
        .arg("--version")
        .output()
        .await;

    match output {
        Ok(o) if o.status.success() => {
            let version = String::from_utf8_lossy(&o.stdout).trim().to_string();
            println!("mise {version} installed successfully");
        }
        _ => {
            // mise installed but not on PATH yet - suggest activation
            println!("mise installed. You may need to add it to your PATH:");
            println!("  export PATH=\"$HOME/.local/bin:$PATH\"");
            println!("Or run: mise activate zsh >> ~/.zshrc");
        }
    }

    // Activate shims by default
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let shell_name = std::path::Path::new(&shell)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("zsh");

    println!("Setting up mise for {shell_name}...");

    // Try to activate mise in the current shell config
    let rc_file = match shell_name {
        "zsh" => dirs::home_dir().map(|h| h.join(".zshrc")),
        "bash" => dirs::home_dir().map(|h| h.join(".bashrc")),
        "fish" => dirs::home_dir().map(|h| h.join(".config/fish/config.fish")),
        _ => None,
    };

    if let Some(rc_path) = rc_file {
        if rc_path.exists() {
            let content = tokio::fs::read_to_string(&rc_path).await.unwrap_or_default();
            let activate_line = format!("eval \"$(mise activate {shell_name})\"");

            if !content.contains("mise activate") {
                println!("Adding mise activation to {}", rc_path.display());
                let mut file = tokio::fs::OpenOptions::new()
                    .append(true)
                    .open(&rc_path)
                    .await?;
                use tokio::io::AsyncWriteExt;
                file.write_all(format!("\n# mise dev tools manager\n{activate_line}\n").as_bytes())
                    .await?;
            } else {
                println!("mise activation already present in {}", rc_path.display());
            }
        }
    }

    println!("\nSetup complete! Restart your shell or run:");
    println!("  eval \"$(mise activate {shell_name})\"");
    Ok(())
}
