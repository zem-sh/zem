use anyhow::Context;
use clap::Args;
use colored::Colorize;

use crate::resolver::{api_client, resolve_environment, resolve_session_id};

#[derive(Args, Clone)]
pub struct EnvArgs {
    /// Session (ID or name); defaults to the session matching the current directory
    #[arg(long, short = 's')]
    pub session: Option<String>,

    /// Environment name; defaults to the session's active environment
    #[arg(long, short = 'e')]
    pub environment: Option<String>,

    /// Command to run with the session's variables (everything after the flags)
    #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
    pub command: Vec<String>,
}

/// Find the session whose base directory contains the current directory
/// (deepest match wins).
async fn resolve_session_by_cwd(
    client: &reqwest::Client,
    url: &str,
) -> anyhow::Result<(i32, String)> {
    let cwd = std::env::current_dir().context("failed to read current directory")?;

    let resp = client.get(format!("{}/api/session", url)).send().await?;
    let body: serde_json::Value = resp.json().await?;
    let items = body["data"]["items"]
        .as_array()
        .cloned()
        .ok_or_else(|| anyhow::anyhow!("unexpected response from server"))?;

    let mut best: Option<(usize, i32, String)> = None;
    for session in &items {
        let Some(dir) = session["base_directory"].as_str() else {
            continue;
        };
        let base = std::path::Path::new(dir);
        if !cwd.starts_with(base) {
            continue;
        }
        let depth = base.components().count();
        if best.as_ref().is_none_or(|(d, _, _)| depth >= *d) {
            best = Some((
                depth,
                session["id"].as_i64().unwrap_or(0) as i32,
                session["name"].as_str().unwrap_or("").to_string(),
            ));
        }
    }

    match best {
        Some((_, id, name)) if id != 0 => Ok((id, name)),
        _ => anyhow::bail!(
            "no session found for directory {}. Use --session to pick one.",
            cwd.display()
        ),
    }
}

fn shell_quote(value: &str) -> String {
    if !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | '/' | ':'))
    {
        return value.to_string();
    }
    format!("'{}'", value.replace('\'', "'\\''"))
}

pub async fn run(args: EnvArgs, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    let (session_id, session_name) = match &args.session {
        Some(input) => {
            let id = resolve_session_id(&client, &url, input).await?;
            (id, input.clone())
        }
        None => resolve_session_by_cwd(&client, &url).await?,
    };
    let env_name = resolve_environment(&client, &url, session_id, args.environment.as_deref())
        .await
        .map_err(|e| anyhow::anyhow!("{} (session '{}')", e, session_name))?;

    let resp = client
        .get(format!(
            "{}/api/variable/resolve?pid={}&environment={}",
            url, session_id, env_name
        ))
        .send()
        .await?;
    let body: serde_json::Value = resp.json().await?;
    let data = &body["data"]["variables"];

    let mut vars: Vec<(String, String)> = data
        .as_object()
        .map(|m| {
            m.iter()
                .map(|(k, v)| (k.clone(), v.as_str().unwrap_or("").to_string()))
                .collect()
        })
        .unwrap_or_default();
    vars.sort_by(|a, b| a.0.cmp(&b.0));

    if json {
        let map: serde_json::Map<String, serde_json::Value> = vars
            .iter()
            .map(|(k, v)| (k.clone(), serde_json::Value::String(v.clone())))
            .collect();
        println!("{}", serde_json::to_string(&map)?);
        return Ok(());
    }

    if args.command.is_empty() {
        if vars.is_empty() {
            eprintln!(
                "{}",
                format!(
                    "No variables for session '{}' environment '{}'.",
                    session_name, env_name
                )
                .dimmed()
            );
            return Ok(());
        }
        for (k, v) in &vars {
            println!("export {}={}", k, shell_quote(v));
        }
        return Ok(());
    }

    let mut cmd = tokio::process::Command::new(&args.command[0]);
    cmd.args(&args.command[1..]);
    for (k, v) in &vars {
        cmd.env(k, v);
    }

    let status = cmd
        .status()
        .await
        .with_context(|| format!("failed to run '{}'", args.command.join(" ")))?;
    std::process::exit(status.code().unwrap_or(1));
}
