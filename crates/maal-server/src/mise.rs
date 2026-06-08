use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::process::Stdio;
use tokio::process::Command;

/// A dev tool managed by mise.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MiseTool {
    pub name: String,
    pub version: String,
    pub installed: bool,
    pub latest: Option<String>,
}

/// A mise task definition.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MiseTask {
    pub name: String,
    pub description: String,
    pub sources: Vec<String>,
    pub depends: Vec<String>,
}

/// Environment variables resolved by mise for a directory.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MiseEnv {
    pub vars: HashMap<String, String>,
}

/// Check if `mise` is installed and available on PATH.
pub async fn is_available() -> bool {
    Command::new("mise")
        .arg("--version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .status()
        .await
        .is_ok()
}

/// Get mise version string.
pub async fn version() -> Result<String> {
    let output = Command::new("mise")
        .arg("--version")
        .output()
        .await?;
    if !output.status.success() {
        bail!("mise --version failed: {}", String::from_utf8_lossy(&output.stderr));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// List all installed and available tools for a given working directory.
pub async fn list_tools(cwd: Option<&str>) -> Result<Vec<MiseTool>> {
    let mut cmd = Command::new("mise");
    cmd.arg("ls").arg("--json");
    if let Some(dir) = cwd {
        cmd.arg("-C").arg(dir);
    }
    let output = cmd.output().await?;
    if !output.status.success() {
        bail!("mise ls failed: {}", String::from_utf8_lossy(&output.stderr));
    }
    let raw: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout)?;
    let tools = raw
        .into_iter()
        .map(|v| {
            let name = v["name"].as_str().unwrap_or("").to_string();
            let version = v["version"].as_str().unwrap_or("").to_string();
            let installed = v["installed"].as_bool().unwrap_or(false);
            let latest = v["latest"].as_str().map(|s| s.to_string());
            MiseTool { name, version, installed, latest }
        })
        .collect();
    Ok(tools)
}

/// List tools available to install (remote).
pub async fn list_remote_tools(tool_name: Option<&str>) -> Result<Vec<String>> {
    let mut cmd = Command::new("mise");
    cmd.arg("ls-remote").arg("--json");
    if let Some(name) = tool_name {
        cmd.arg(name);
    }
    let output = cmd.output().await?;
    if !output.status.success() {
        bail!("mise ls-remote failed: {}", String::from_utf8_lossy(&output.stderr));
    }
    let raw: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout)?;
    let versions = raw
        .into_iter()
        .filter_map(|v| v.as_str().map(|s| s.to_string()))
        .collect();
    Ok(versions)
}

/// Install a tool at a specific version (or latest if version is None).
pub async fn install_tool(name: &str, version: Option<&str>) -> Result<()> {
    let mut cmd = Command::new("mise");
    cmd.arg("use").arg("--yes");
    let spec = match version {
        Some(v) => format!("{name}@{v}"),
        None => name.to_string(),
    };
    cmd.arg(&spec);
    let status = cmd.status().await?;
    if !status.success() {
        bail!("mise use {spec} failed");
    }
    Ok(())
}

/// Uninstall a tool version.
pub async fn uninstall_tool(name: &str, version: &str) -> Result<()> {
    let status = Command::new("mise")
        .arg("uninstall")
        .arg("--yes")
        .arg(format!("{name}@{version}"))
        .status()
        .await?;
    if !status.success() {
        bail!("mise uninstall {name}@{version} failed");
    }
    Ok(())
}

/// List all mise tasks for a given working directory.
pub async fn list_tasks(cwd: Option<&str>) -> Result<Vec<MiseTask>> {
    let mut cmd = Command::new("mise");
    cmd.arg("tasks").arg("ls").arg("--json");
    if let Some(dir) = cwd {
        cmd.arg("-C").arg(dir);
    }
    let output = cmd.output().await?;
    if !output.status.success() {
        bail!("mise tasks ls failed: {}", String::from_utf8_lossy(&output.stderr));
    }
    let raw: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout)?;
    let tasks = raw
        .into_iter()
        .map(|v| {
            let name = v["name"].as_str().unwrap_or("").to_string();
            let description = v["description"].as_str().unwrap_or("").to_string();
            let sources = v["sources"]
                .as_array()
                .map(|a| a.iter().filter_map(|s| s.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let depends = v["depends"]
                .as_array()
                .map(|a| a.iter().filter_map(|s| s.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            MiseTask { name, description, sources, depends }
        })
        .collect();
    Ok(tasks)
}

/// Run a mise task, streaming output via a tokio channel.
/// Returns the exit code.
pub async fn run_task(
    task_name: &str,
    cwd: Option<&str>,
    tx: tokio::sync::mpsc::Sender<std::io::Result<String>>,
) -> Result<i32> {
    let mut cmd = Command::new("mise");
    cmd.arg("run").arg(task_name);
    if let Some(dir) = cwd {
        cmd.arg("-C").arg(dir);
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd.spawn()?;
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();

    // Forward stdout
    let tx1 = tx.clone();
    tokio::spawn(async move {
        use tokio::io::{AsyncBufReadExt, BufReader};
        let reader = BufReader::new(stdout);
        let mut line_reader = reader.lines();
        while let Ok(Some(line)) = line_reader.next_line().await {
            let _ = tx1.send(Ok(line + "\n")).await;
        }
    });

    // Forward stderr
    tokio::spawn(async move {
        use tokio::io::{AsyncBufReadExt, BufReader};
        let reader = BufReader::new(stderr);
        let mut line_reader = reader.lines();
        while let Ok(Some(line)) = line_reader.next_line().await {
            let _ = tx.send(Ok(line + "\n")).await;
        }
    });

    let status = child.wait().await?;
    Ok(status.code().unwrap_or(1))
}

/// Resolve environment variables that mise would inject for a directory.
/// This runs `mise env --json` and returns the key-value pairs.
pub async fn resolve_env(cwd: Option<&str>) -> Result<MiseEnv> {
    let mut cmd = Command::new("mise");
    cmd.arg("env").arg("--json");
    if let Some(dir) = cwd {
        cmd.arg("-C").arg(dir);
    }
    let output = cmd.output().await?;
    if !output.status.success() {
        bail!("mise env failed: {}", String::from_utf8_lossy(&output.stderr));
    }
    let vars: HashMap<String, String> = serde_json::from_slice(&output.stdout)?;
    Ok(MiseEnv { vars })
}

/// Get the mise activation hook script for a given shell.
/// Returns something like `eval "$(mise activate zsh)"`.
pub async fn activation_script(shell: &str) -> Result<String> {
    let output = Command::new("mise")
        .args(["activate", "--shims"])
        .arg(shell)
        .output()
        .await?;
    if !output.status.success() {
        bail!("mise activate failed: {}", String::from_utf8_lossy(&output.stderr));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// Trust a config file path (marks it as safe for mise).
pub async fn trust_config(path: &str) -> Result<()> {
    let status = Command::new("mise")
        .arg("trust")
        .arg(path)
        .status()
        .await?;
    if !status.success() {
        bail!("mise trust {path} failed");
    }
    Ok(())
}

/// Install all tools defined in a mise config for a directory.
pub async fn install_all(cwd: Option<&str>) -> Result<()> {
    let mut cmd = Command::new("mise");
    cmd.arg("install").arg("--yes");
    if let Some(dir) = cwd {
        cmd.arg("-C").arg(dir);
    }
    let status = cmd.status().await?;
    if !status.success() {
        bail!("mise install failed");
    }
    Ok(())
}
