use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonManifest {
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub pane_kinds: Vec<String>,
    pub wasm_file: String,
    pub commands: Vec<AddonCommandDef>,
    #[serde(default)]
    pub allowed_commands: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonCommandDef {
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub parameters: std::collections::HashMap<String, AddonCommandParam>,
    #[serde(skip)]
    pub addon_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonCommandParam {
    #[serde(rename = "type")]
    pub param_type: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonCommandInput {
    pub command: String,
    pub params: serde_json::Value,
    pub pane: AddonPaneContext,
    pub workspace: AddonWorkspaceContext,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonPaneContext {
    pub uuid: String,
    pub workspace_uuid: String,
    pub kind: String,
    pub name: String,
    pub cwd: Option<String>,
    pub status: String,
    pub extra: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonWorkspaceContext {
    pub uuid: String,
    pub server_uuid: String,
    pub name: String,
    pub cwd: Option<String>,
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonCommandOutput {
    pub success: bool,
    pub data: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl AddonCommandOutput {
    pub fn ok(data: serde_json::Value) -> Self {
        Self {
            success: true,
            data,
            error: None,
        }
    }

    pub fn err(message: impl Into<String>) -> Self {
        Self {
            success: false,
            data: serde_json::Value::Null,
            error: Some(message.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonInfo {
    pub manifest: AddonManifest,
    pub loaded: bool,
    pub error: Option<String>,
}
