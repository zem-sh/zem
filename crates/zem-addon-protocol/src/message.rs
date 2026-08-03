//! Wire types for the JSON-over-Unix-socket protocol shared by the zem host,
//! the addon SDK, and addon processes.

use serde::{Deserialize, Serialize};

/// A single line-delimited JSON message exchanged over the addon sockets.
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

impl JsonMessage {
    pub fn request(id: u64, method: &str, params: serde_json::Value) -> Self {
        Self {
            id: Some(id),
            method: Some(method.to_string()),
            params: Some(params),
            result: None,
            error: None,
        }
    }

    pub fn response(id: Option<u64>, result: serde_json::Value) -> Self {
        Self {
            id,
            method: None,
            params: None,
            result: Some(result),
            error: None,
        }
    }

    pub fn error(id: Option<u64>, error: String) -> Self {
        Self {
            id,
            method: None,
            params: None,
            result: None,
            error: Some(error),
        }
    }

    /// An unsolicited server-push message (e.g. `output_event`).
    pub fn event(method: &str, params: serde_json::Value) -> Self {
        Self {
            id: None,
            method: Some(method.to_string()),
            params: Some(params),
            result: None,
            error: None,
        }
    }
}

/// Output event streamed from an addon pane (e.g. terminal output).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutputEvent {
    pub data: Vec<u8>,
    pub exited: bool,
}
