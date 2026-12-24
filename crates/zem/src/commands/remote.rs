//! `zem server remote` — publish this server on the tailnet via Tailscale Serve.
//!
//! The server keeps listening on loopback; `tailscale serve` is what becomes
//! reachable, and it is what tells the server who is calling. So this command is
//! a thin driver over the admin API, which is itself only reachable locally.

use clap::Subcommand;
use colored::Colorize;

use crate::remote as tailscale;
use crate::resolver::api_client;

#[derive(Subcommand, Clone)]
pub enum RemoteCommand {
    /// Publish the server on your Tailscale network and print a pairing code
    Enable {
        /// Port to publish. Defaults to the port the server is listening on.
        #[arg(long)]
        port: Option<u16>,
    },
    /// Stop publishing on the tailnet
    Disable,
    /// Show Tailscale and Serve status
    Status,
}

pub async fn run(cmd: RemoteCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        RemoteCommand::Status => status(json).await,
        RemoteCommand::Enable { port } => enable(port, json).await,
        RemoteCommand::Disable => disable(json).await,
    }
}

/// Build the admin URL from the local server's info file rather than a hardcoded
/// `127.0.0.1:50051`, so a server started on another port still works.
fn admin_client() -> anyhow::Result<(reqwest::Client, String)> {
    api_client("local")
}

async fn status(json: bool) -> anyhow::Result<()> {
    let (client, url) = admin_client()?;
    let resp = client.get(format!("{url}/api/admin/remote")).send().await?;
    if !resp.status().is_success() {
        anyhow::bail!(
            "server rejected the request: {} (is the server running, and are you on it?)",
            resp.status()
        );
    }
    let body: serde_json::Value = resp.json().await?;
    let data = &body["data"];

    if json {
        println!("{}", serde_json::to_string_pretty(data)?);
        return Ok(());
    }

    let installed = data["installed"].as_bool().unwrap_or(false);
    let connected = data["connected"].as_bool().unwrap_or(false);
    let serve_url = data["serve_url"].as_str().filter(|s| !s.is_empty());

    println!(
        "Tailscale:  {}",
        if !installed {
            "not installed".red().to_string()
        } else if !connected {
            "installed, not connected".yellow().to_string()
        } else {
            format!(
                "connected to {}",
                data["tailnet"].as_str().unwrap_or("a tailnet")
            )
            .green()
            .to_string()
        }
    );

    if let Some(error) = data["error"].as_str().filter(|s| !s.is_empty()) {
        println!("Detail:     {error}");
    }
    println!(
        "HTTPS:      {}",
        if data["https_enabled"].as_bool().unwrap_or(false) {
            "enabled on the tailnet".green().to_string()
        } else {
            // Serve cannot issue a URL without it.
            "not enabled — `tailscale serve` will offer to turn it on"
                .yellow()
                .to_string()
        }
    );
    match serve_url {
        Some(url) => {
            println!("Published:  {}", url.cyan());
            println!(
                "            {}",
                "anyone on this tailnet still needs to be approved".dimmed()
            );
        }
        None => println!("Published:  {}", "no".dimmed()),
    }
    Ok(())
}

async fn enable(port: Option<u16>, json: bool) -> anyhow::Result<()> {
    let (client, url) = admin_client()?;
    let resp = client
        .post(format!("{url}/api/admin/remote/enable"))
        .json(&serde_json::json!({ "port": port }))
        .send()
        .await?;

    let status = resp.status();
    let body: serde_json::Value = resp.json().await.unwrap_or_else(|_| serde_json::json!({}));
    if !status.is_success() {
        let message = body
            .as_str()
            .or_else(|| body["error"].as_str())
            .unwrap_or("unknown error");
        anyhow::bail!("could not publish on the tailnet: {message}");
    }

    let data = &body["data"];
    if json {
        println!("{}", serde_json::to_string_pretty(data)?);
        return Ok(());
    }

    let serve_url = data["status"]["serve_url"]
        .as_str()
        .unwrap_or("(no tailnet name reported)");
    let code = data["pairing_code"].as_str().unwrap_or("");

    println!("{} Published on the tailnet", "✓".green().bold());
    println!("  URL:   {}", serve_url.cyan());
    println!("  Code:  {}", code.white().bold());
    println!(
        "  Valid: {}",
        data["code_expires_at"].as_str().unwrap_or("")
    );
    println!();
    println!(
        "  On another device on the same tailnet, open {} and enter the code.",
        serve_url.cyan()
    );
    println!(
        "  Or from the CLI: {}",
        format!("zem connection connect {serve_url} --code {code}").white()
    );
    println!();
    println!(
        "  {}",
        "The code is single-use and expires in minutes. Nothing else about the \
         server's bindings changed."
            .dimmed()
    );
    Ok(())
}

async fn disable(json: bool) -> anyhow::Result<()> {
    let (client, url) = admin_client()?;
    let resp = client
        .post(format!("{url}/api/admin/remote/disable"))
        .send()
        .await?;

    let status = resp.status();
    if !status.is_success() {
        anyhow::bail!("could not stop publishing: {status}");
    }
    if json {
        println!(
            "{}",
            serde_json::to_string(&serde_json::json!({"published": false}))?
        );
        return Ok(());
    }
    println!(
        "{} No longer published on the tailnet. Devices keep their tokens, so if \
         they were relying on the ts.net URL they will need `zem server remote enable` again.",
        "✓".green().bold()
    );
    Ok(())
}

/// Used by `zem server remote enable` when the server is not reachable, to say *why*.
pub fn describe_missing_tailscale() -> &'static str {
    "Tailscale is not installed on this machine. Get it from https://tailscale.com/download, \
     then run `zem server remote enable` again."
}

/// Whether the `tailscale` binary exists, for a fast pre-flight before calling
/// the server (which would otherwise report its own failure second-hand).
pub async fn installed() -> bool {
    tailscale::detect().await.installed
}
