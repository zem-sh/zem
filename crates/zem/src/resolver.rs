use crate::commands::connection;

/// Get the base URL for a connection name.
pub fn base_url(conn: &str) -> anyhow::Result<String> {
    let entry = connection::get_server_by_name(conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    Ok(format!("http://{}", entry.address))
}

/// Get the user UUID for a connection name.
pub fn user_uuid(conn: &str) -> anyhow::Result<String> {
    let entry = connection::get_server_by_name(conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    entry
        .user
        .ok_or_else(|| anyhow::anyhow!("no user configured for connection '{}'", conn))
}

/// Create a reqwest client with the X-User-UUID header for a connection.
pub fn api_client(conn: &str) -> anyhow::Result<(reqwest::Client, String)> {
    let url = base_url(conn)?;
    let uuid = user_uuid(conn)?;
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        "X-User-UUID",
        uuid.parse().map_err(|_| anyhow::anyhow!("invalid UUID"))?,
    );
    let client = reqwest::Client::builder()
        .default_headers(headers)
        .build()
        .map_err(|e| anyhow::anyhow!("failed to create HTTP client: {}", e))?;
    Ok((client, url))
}

/// Resolve a project identifier (ID or name) to a numeric project ID.
pub async fn resolve_project_id(
    client: &reqwest::Client,
    base_url: &str,
    input: &str,
) -> anyhow::Result<i32> {
    if let Ok(id) = input.parse::<i32>() {
        return Ok(id);
    }

    let resp = client
        .get(format!("{}/api/project", base_url))
        .send()
        .await?;
    let body: serde_json::Value = resp.json().await?;
    let items = body["data"]["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    if let Some(project) = items.iter().find(|p| p["name"].as_str() == Some(input)) {
        return Ok(project["id"].as_i64().unwrap_or(0) as i32);
    }

    anyhow::bail!("project '{}' not found", input)
}

/// Resolve an environment name. If provided, use it directly.
/// Otherwise, look up the project's active environment.
pub async fn resolve_environment(
    client: &reqwest::Client,
    base_url: &str,
    project_id: i32,
    environment: Option<&str>,
) -> anyhow::Result<String> {
    if let Some(name) = environment {
        return Ok(name.to_string());
    }

    let resp = client
        .get(format!("{}/api/project/{}", base_url, project_id))
        .send()
        .await?;
    let body: serde_json::Value = resp.json().await?;
    let project = &body["data"];

    if let Some(active_id) = project["active_environment_id"].as_i64() {
        let resp = client
            .get(format!("{}/api/environment?wid={}", base_url, project_id))
            .send()
            .await?;
        let body: serde_json::Value = resp.json().await?;
        let envs = body["data"]["items"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        if let Some(env) = envs.iter().find(|e| e["id"].as_i64() == Some(active_id)) {
            return Ok(env["name"].as_str().unwrap_or("development").to_string());
        }
    }

    anyhow::bail!("no environment specified and no active environment set for this project")
}
