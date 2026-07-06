use serde::{Deserialize, Serialize};

/// Output event from a pane (e.g., terminal output)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutputEvent {
    pub data: Vec<u8>,
    pub exited: bool,
}

/// Response from on_create handler (internal)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct CreateResponse {
    pub extra: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collection: Option<String>,
}

/// Response from command execution (internal)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct CommandResponse {
    pub is_final: bool,
    pub payload: Vec<u8>,
    #[serde(default)]
    pub error: String,
}
