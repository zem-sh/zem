use anyhow::{Context, Result};
use std::fs;
use std::path::{Path, PathBuf};

pub struct ServerClient {
    http: reqwest::Client,
    base_url: String,
}

impl ServerClient {
    pub fn from_connection(name: &str, data_dir: Option<&Path>) -> Result<Self> {
        let connections_path = data_dir
            .map(Path::to_path_buf)
            .unwrap_or_else(default_data_dir)
            .join("connections.json");
        let content = fs::read_to_string(&connections_path)
            .with_context(|| format!("failed to read {}", connections_path.display()))?;
        let file: serde_json::Value =
            serde_json::from_str(&content).context("failed to parse connections.json")?;
        let server = file
            .get("servers")
            .and_then(|servers| servers.as_array())
            .and_then(|servers| {
                servers.iter().find(|server| {
                    server.get("name").and_then(|value| value.as_str()) == Some(name)
                })
            })
            .ok_or_else(|| anyhow::anyhow!("connection '{}' not found", name))?;
        let address = server
            .get("address")
            .and_then(|value| value.as_str())
            .ok_or_else(|| anyhow::anyhow!("connection '{}' has no address", name))?;

        let mut headers = reqwest::header::HeaderMap::new();
        if let Some(user) = server.get("user").and_then(|value| value.as_str()) {
            headers.insert(
                "X-User-UUID",
                user.parse()
                    .context("invalid user UUID in connections.json")?,
            );
        }

        let http = reqwest::Client::builder()
            .default_headers(headers)
            .timeout(std::time::Duration::from_secs(3))
            .build()?;

        Ok(Self {
            http,
            base_url: format!("http://{}", address),
        })
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub async fn status(&self) -> Result<reqwest::StatusCode> {
        Ok(self
            .http
            .get(format!("{}/api/user/info", self.base_url))
            .send()
            .await?
            .status())
    }

    pub async fn info(&self) -> Result<(reqwest::StatusCode, serde_json::Value)> {
        let response = self
            .http
            .get(format!("{}/api/admin/server-info", self.base_url))
            .send()
            .await?;
        let status = response.status();
        let body = response.json().await?;
        Ok((status, body))
    }

    pub async fn open_web_app(&self) -> Result<()> {
        let status = self.status().await?;
        if !status.is_success() {
            anyhow::bail!("server returned {}", status);
        }
        opener::open_browser(&self.base_url)?;
        Ok(())
    }
}

fn default_data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".zem")
}
