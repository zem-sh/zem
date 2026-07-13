use crate::commands::connection;

/// Get the base URL for a connection name.
pub fn base_url(conn: &str) -> anyhow::Result<String> {
    let entry = connection::get_server_by_name(conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    Ok(format!("http://{}", entry.address))
}

/// Resolve a workspace identifier (ID or name) to a numeric workspace ID.
pub async fn resolve_workspace_id(base_url: &str, input: &str) -> anyhow::Result<i32> {
    if let Ok(id) = input.parse::<i32>() {
        return Ok(id);
    }

    let client = reqwest::Client::new();
    let resp = client.get(format!("{}/api/workspaces", base_url)).send().await?;
    let body: serde_json::Value = resp.json().await?;
    let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

    if let Some(ws) = items.iter().find(|w| w["name"].as_str() == Some(input)) {
        return Ok(ws["id"].as_i64().unwrap_or(0) as i32);
    }

    anyhow::bail!("workspace '{}' not found", input);
}

/// Resolve an environment name. If provided, use it directly.
/// Otherwise, look up the workspace's active environment.
pub async fn resolve_environment(
    base_url: &str,
    ws_id: i32,
    environment: Option<&str>,
) -> anyhow::Result<String> {
    if let Some(name) = environment {
        return Ok(name.to_string());
    }

    let client = reqwest::Client::new();
    let resp = client.get(format!("{}/api/workspaces/{}", base_url, ws_id)).send().await?;
    let body: serde_json::Value = resp.json().await?;
    let ws = &body["data"];

    if let Some(active_id) = ws["active_environment_id"].as_i64() {
        let resp = client.get(format!("{}/api/environments/by-workspace/{}", base_url, ws_id)).send().await?;
        let body: serde_json::Value = resp.json().await?;
        let envs = body["data"]["items"].as_array().cloned().unwrap_or_default();
        if let Some(env) = envs.iter().find(|e| e["id"].as_i64() == Some(active_id)) {
            return Ok(env["name"].as_str().unwrap_or("development").to_string());
        }
    }

    anyhow::bail!("no environment specified and no active environment set for this workspace");
}
