use serde::{Deserialize, Serialize};

/// Output event from a pane (e.g., terminal output)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutputEvent {
    pub data: Vec<u8>,
    pub exited: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub(crate) struct JsonMessage {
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
