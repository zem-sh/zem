use anyhow::Result;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;

#[derive(Debug, Serialize, Deserialize)]
pub struct JsonMessage {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone)]
pub struct JsonAddonClient {
    socket_path: String,
    next_id: std::sync::Arc<std::sync::atomic::AtomicU64>,
}

impl JsonAddonClient {
    pub fn new(socket_path: String) -> Self {
        Self {
            socket_path,
            next_id: std::sync::Arc::new(std::sync::atomic::AtomicU64::new(1)),
        }
    }

    pub async fn send_request(&self, method: &str, params: serde_json::Value) -> Result<serde_json::Value> {
        let stream = UnixStream::connect(&self.socket_path).await?;
        let (reader, mut writer) = stream.into_split();

        let id = self.next_id.fetch_add(1, std::sync::atomic::Ordering::SeqCst);

        let msg = JsonMessage {
            id: Some(id),
            method: Some(method.to_string()),
            params: Some(params),
            result: None,
            error: None,
        };

        let mut line = serde_json::to_string(&msg)?;
        line.push('\n');
        writer.write_all(line.as_bytes()).await?;
        writer.flush().await?;

        // Read response
        let mut reader = AsyncBufReader::new(reader);
        let mut response_line = String::new();
        reader.read_line(&mut response_line).await?;

        let resp: JsonMessage = serde_json::from_str(&response_line)?;

        if let Some(err) = resp.error {
            return Err(anyhow::anyhow!(err));
        }

        Ok(resp.result.unwrap_or(serde_json::Value::Null))
    }

    pub async fn subscribe_output(&self, pane_id: i32) -> Result<tokio::sync::mpsc::Receiver<OutputEvent>> {
        let stream = UnixStream::connect(&self.socket_path).await?;
        let (reader, mut writer) = stream.into_split();

        let id = self.next_id.fetch_add(1, std::sync::atomic::Ordering::SeqCst);

        let msg = JsonMessage {
            id: Some(id),
            method: Some("subscribe_output".to_string()),
            params: Some(serde_json::json!({
                "pane_id": pane_id,
            })),
            result: None,
            error: None,
        };

        let mut line = serde_json::to_string(&msg)?;
        line.push('\n');
        writer.write_all(line.as_bytes()).await?;
        writer.flush().await?;

        // Read initial response
        let mut buf_reader = AsyncBufReader::new(reader);
        let mut response_line = String::new();
        buf_reader.read_line(&mut response_line).await?;

        let resp: JsonMessage = serde_json::from_str(&response_line)?;
        if let Some(err) = resp.error {
            return Err(anyhow::anyhow!(err));
        }

        // Spawn task to read output events
        let (tx, rx) = tokio::sync::mpsc::channel(256);
        tokio::spawn(async move {
            let mut line = String::new();
            loop {
                line.clear();
                match buf_reader.read_line(&mut line).await {
                    Ok(0) => break,
                    Ok(_) => {
                        if let Ok(msg) = serde_json::from_str::<JsonMessage>(&line) {
                            if msg.method.as_deref() == Some("output_event") {
                                if let Some(params) = msg.params {
                                    if let Ok(event) = serde_json::from_value::<OutputEvent>(params) {
                                        if tx.send(event).await.is_err() {
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
        });

        Ok(rx)
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct OutputEvent {
    pub data: Vec<u8>,
    pub exited: bool,
}
