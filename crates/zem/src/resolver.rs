use crate::commands::connection;

/// Get the base URL for a connection name.
///
/// A `*.ts.net` address defaults to https, because that is where `tailscale
/// serve` terminates TLS; anything else is treated as a plain local or LAN
/// listener.
pub fn base_url(conn: &str) -> anyhow::Result<String> {
    let entry = connection::get_server_by_name(conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    Ok(connection::connect_url(&entry.address))
}

/// The bearer token configured for a connection, if it has one.
///
/// Local connections deliberately have none: the server recognises the loopback
/// socket as its owner, so there is nothing to configure or to leak.
pub fn token(conn: &str) -> anyhow::Result<Option<String>> {
    let entry = connection::get_server_by_name(conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    Ok(entry.token.filter(|t| !t.trim().is_empty()))
}

/// Create a reqwest client for a connection, attaching a bearer token only when
/// the connection actually needs one.
pub fn api_client(conn: &str) -> anyhow::Result<(reqwest::Client, String)> {
    let entry = connection::get_server_by_name(conn)
        .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", conn))?;
    let url = connection::connect_url(&entry.address);
    let mut headers = reqwest::header::HeaderMap::new();
    if let Some(token) = entry.token.filter(|t| !t.trim().is_empty()) {
        headers.insert(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {token}")
                .parse()
                .map_err(|_| anyhow::anyhow!("invalid token for connection '{conn}'"))?,
        );
    }
    let mut builder = reqwest::Client::builder().default_headers(headers);
    // A loopback server never goes through a proxy. Ambient `http_proxy` /
    // `all_proxy` settings (common in developer shells) would otherwise route
    // `127.0.0.1` through the proxy and fail with "Connection refused" even
    // while the local zem server is listening.
    if connection::is_loopback(&entry.address) {
        builder = builder.no_proxy();
    }
    let client = builder
        .build()
        .map_err(|e| anyhow::anyhow!("failed to create HTTP client: {}", e))?;
    Ok((client, url))
}

/// Resolve a session identifier (ID or name) to a numeric session ID.
pub async fn resolve_session_id(
    client: &reqwest::Client,
    base_url: &str,
    input: &str,
) -> anyhow::Result<i32> {
    if let Ok(id) = input.parse::<i32>() {
        return Ok(id);
    }

    let resp = client
        .get(format!("{}/api/session", base_url))
        .send()
        .await?;
    let body: serde_json::Value = resp.json().await?;
    let items = body["data"]["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();

    if let Some(session) = items.iter().find(|p| p["name"].as_str() == Some(input)) {
        return Ok(session["id"].as_i64().unwrap_or(0) as i32);
    }

    anyhow::bail!("session '{}' not found", input)
}

/// Resolve an environment name. If provided, use it directly.
/// Otherwise, look up the session's active environment.
pub async fn resolve_environment(
    client: &reqwest::Client,
    base_url: &str,
    session_id: i32,
    environment: Option<&str>,
) -> anyhow::Result<String> {
    if let Some(name) = environment {
        return Ok(name.to_string());
    }

    let resp = client
        .get(format!("{}/api/session/{}", base_url, session_id))
        .send()
        .await?;
    let body: serde_json::Value = resp.json().await?;
    let session = &body["data"];

    if let Some(active_id) = session["active_environment_id"].as_i64() {
        let resp = client
            .get(format!("{}/api/environment?wid={}", base_url, session_id))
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

    anyhow::bail!("no environment specified and no active environment set for this session")
}
