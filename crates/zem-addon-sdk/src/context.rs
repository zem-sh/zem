use std::sync::Arc;
use base64::Engine;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;
use tokio::sync::Mutex;

use crate::types::JsonMessage;

// ---------------------------------------------------------------------------
// JSON client (internal)
// ---------------------------------------------------------------------------

struct JsonClient {
    socket_path: String,
    stream: Option<UnixStream>,
    next_id: u64,
}

impl JsonClient {
    fn new(socket_path: String) -> Self {
        Self {
            socket_path,
            stream: None,
            next_id: 1,
        }
    }

    async fn send_request(&mut self, method: &str, params: serde_json::Value) -> Result<serde_json::Value, String> {
        // Connect if needed
        if self.stream.is_none() {
            self.stream = Some(
                UnixStream::connect(&self.socket_path)
                    .await
                    .map_err(|e| format!("connect failed: {}", e))?
            );
        }

        let id = self.next_id;
        self.next_id += 1;

        let msg = JsonMessage {
            id: Some(id),
            method: Some(method.to_string()),
            params: Some(params),
            result: None,
            error: None,
        };

        let mut line = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
        line.push('\n');

        let stream = self.stream.as_mut().ok_or("not connected")?;

        // Try to send, reconnect on failure
        if stream.write_all(line.as_bytes()).await.is_err() || stream.flush().await.is_err() {
            self.stream = Some(
                UnixStream::connect(&self.socket_path)
                    .await
                    .map_err(|e| format!("reconnect failed: {}", e))?
            );
            let stream = self.stream.as_mut().ok_or("not connected")?;
            stream.write_all(line.as_bytes()).await.map_err(|e| e.to_string())?;
            stream.flush().await.map_err(|e| e.to_string())?;
        }

        // Read response
        let stream = self.stream.as_mut().ok_or("not connected")?;
        let mut reader = AsyncBufReader::new(stream);
        let mut response_line = String::new();
        reader.read_line(&mut response_line).await.map_err(|e| e.to_string())?;

        let resp: JsonMessage = serde_json::from_str(&response_line).map_err(|e| e.to_string())?;

        if let Some(err) = resp.error {
            return Err(err);
        }

        Ok(resp.result.unwrap_or(serde_json::Value::Null))
    }
}

// ---------------------------------------------------------------------------
// AddonContext — the public API addons interact with
// ---------------------------------------------------------------------------

/// Context passed to addon handlers, providing access to server communication.
#[derive(Clone)]
pub struct AddonContext {
    client: Arc<Mutex<JsonClient>>,
    pane_id: i32,
    addon_id: String,
    cwd: String,
    pub payload: Vec<u8>,
}

impl AddonContext {
    pub fn new(db_endpoint: &str, pane_id: i32, addon_id: &str) -> Self {
        let path = db_endpoint.strip_prefix("unix://").unwrap_or(db_endpoint);
        Self {
            client: Arc::new(Mutex::new(JsonClient::new(path.to_string()))),
            pane_id,
            addon_id: addon_id.to_string(),
            cwd: String::new(),
            payload: Vec::new(),
        }
    }

    pub fn set_pane_id(&mut self, pane_id: i32) {
        self.pane_id = pane_id;
    }

    pub fn pane_id(&self) -> i32 {
        self.pane_id
    }

    /// The resolved project working directory for the current pane, injected by
    /// the server (pane → tab → project cwd). Empty when unknown.
    pub fn cwd(&self) -> &str {
        &self.cwd
    }

    pub(crate) fn set_resolved_cwd(&mut self, cwd: &str) {
        self.cwd = cwd.to_string();
    }

    pub fn payload<T: serde::de::DeserializeOwned>(&self) -> Result<T, String> {
        serde_json::from_slice(&self.payload)
            .map_err(|e| format!("failed to deserialize payload: {}", e))
    }

    async fn send_request(&self, method: &str, params: serde_json::Value) -> anyhow::Result<serde_json::Value> {
        let mut client = self.client.lock().await;
        client.send_request(method, params).await.map_err(anyhow::Error::msg)
    }

    /// Set the status of the current pane
    pub async fn set_status(&self, status: &str) -> anyhow::Result<()> {
        self.send_request("set_status", serde_json::json!({
            "pane_id": self.pane_id,
            "status": status,
        })).await?;
        Ok(())
    }

    /// Set extra metadata as raw string
    pub async fn set_extra_raw(&self, extra: &str) -> anyhow::Result<()> {
        self.send_request("set_extra", serde_json::json!({
            "pane_id": self.pane_id,
            "extra": extra,
        })).await?;
        Ok(())
    }

    /// Set extra metadata as JSON value
    pub async fn set_extra(&self, extra: &serde_json::Value) -> anyhow::Result<()> {
        self.set_extra_raw(&extra.to_string()).await
    }

    /// Get extra metadata as string
    pub async fn get_extra(&self) -> anyhow::Result<String> {
        let resp = self.send_request("get_extra", serde_json::json!({
            "pane_id": self.pane_id,
        })).await?;
        Ok(resp.get("extra").and_then(|v| v.as_str()).unwrap_or("").to_string())
    }

    /// Get extra metadata as JSON value
    pub async fn get_extra_json(&self) -> anyhow::Result<serde_json::Value> {
        let raw = self.get_extra().await?;
        Ok(serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null))
    }

    /// Set the working directory for the current pane
    pub async fn set_cwd(&self, cwd: &str) -> anyhow::Result<()> {
        self.send_request("set_cwd", serde_json::json!({
            "pane_id": self.pane_id,
            "cwd": cwd,
        })).await?;
        Ok(())
    }

    /// Append data to persistent storage
    pub async fn append_data(&self, key: &str, data: &[u8]) -> anyhow::Result<()> {
        self.append_data_inner(Some(self.pane_id), key, data).await
    }

    /// Get data from persistent storage
    pub async fn get_data(&self, key: &str) -> anyhow::Result<Vec<u8>> {
        self.get_data_inner(Some(self.pane_id), key).await
    }

    /// Send a notification to the user
    pub async fn notify(&self, title: &str, body: &str, level: &str, silent: bool, action: Option<serde_json::Value>) -> anyhow::Result<()> {
        let mut params = serde_json::json!({
            "pane_id": self.pane_id,
            "title": title,
            "body": body,
            "level": level,
            "silent": silent,
        });
        if let Some(action) = action {
            params["action"] = action;
        }
        self.send_request("notify", params).await?;
        Ok(())
    }

    /// Update an addon action item (view, options, and optional badge)
    pub async fn set_action(&self, action_id: &str, data: &serde_json::Value) -> anyhow::Result<()> {
        self.send_request("update_action", serde_json::json!({
            "addon_id": self.addon_id,
            "action_id": action_id,
            "data": data,
        })).await?;
        Ok(())
    }

    /// Validate that a user has access to a given path
    pub async fn validate_path_access(&self, path: &str, user_uuid: &str) -> anyhow::Result<()> {
        self.send_request("validate_path_access", serde_json::json!({
            "path": path,
            "user_uuid": user_uuid,
        })).await?;
        Ok(())
    }

    /// Get addon settings (stored under key "settings" in addon data, no pane scope)
    pub async fn get_settings(&self) -> anyhow::Result<serde_json::Value> {
        let data = self.get_data_global("settings").await?;
        if data.is_empty() {
            return Ok(serde_json::Value::Object(serde_json::Map::new()));
        }
        Ok(serde_json::from_slice(&data).unwrap_or(serde_json::Value::Object(serde_json::Map::new())))
    }

    /// Set addon settings (stored under key "settings" in addon data, no pane scope)
    pub async fn set_settings(&self, settings: &serde_json::Value) -> anyhow::Result<()> {
        let data = serde_json::to_vec(settings).unwrap_or_default();
        self.send_request("set_addon_data", serde_json::json!({
            "addon_id": self.addon_id,
            "key": "settings",
            "data": base64::engine::general_purpose::STANDARD.encode(&data),
        })).await?;
        Ok(())
    }

    /// Get data from global (non-pane-scoped) persistent storage
    pub async fn get_global_data(&self, key: &str) -> anyhow::Result<Vec<u8>> {
        self.get_data_global(key).await
    }

    /// Set data in global (non-pane-scoped) persistent storage (replace semantics)
    pub async fn set_global_data(&self, key: &str, data: &[u8]) -> anyhow::Result<()> {
        self.send_request("set_addon_data", serde_json::json!({
            "addon_id": self.addon_id,
            "key": key,
            "data": base64::engine::general_purpose::STANDARD.encode(data),
        })).await?;
        Ok(())
    }

    /// Set data in per-pane persistent storage (replace semantics)
    pub async fn set_pane_data(&self, pane_id: i32, key: &str, data: &[u8]) -> anyhow::Result<()> {
        self.send_request("set_addon_data", serde_json::json!({
            "addon_id": self.addon_id,
            "pane_id": pane_id,
            "key": key,
            "data": base64::engine::general_purpose::STANDARD.encode(data),
        })).await?;
        Ok(())
    }

    /// Get data from global (non-pane-scoped) persistent storage
    async fn get_data_global(&self, key: &str) -> anyhow::Result<Vec<u8>> {
        self.get_data_inner(None, key).await
    }

    async fn append_data_inner(&self, pane_id: Option<i32>, key: &str, data: &[u8]) -> anyhow::Result<()> {
        self.send_request("append_data", serde_json::json!({
            "addon_id": self.addon_id,
            "pane_id": pane_id,
            "key": key,
            "data": base64::engine::general_purpose::STANDARD.encode(data),
        })).await?;
        Ok(())
    }

    async fn get_data_inner(&self, pane_id: Option<i32>, key: &str) -> anyhow::Result<Vec<u8>> {
        let resp = self.send_request("get_data", serde_json::json!({
            "addon_id": self.addon_id,
            "pane_id": pane_id,
            "key": key,
            "from_seq": 0,
            "limit": 0,
        })).await?;
        let rows = resp.get("rows").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let mut data = Vec::new();
        for row in rows {
            if let Some(d) = row.get("data").and_then(|v| v.as_str()) {
                if let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(d) {
                    data.extend_from_slice(&decoded);
                }
            }
        }
        Ok(data)
    }
}
