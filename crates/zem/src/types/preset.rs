use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Preset {
    pub preset: PresetMeta,
    #[serde(default)]
    pub sessions: Vec<PresetSession>,
    #[serde(default)]
    pub tabs: Vec<PresetTab>,
    #[serde(default)]
    pub panes: Vec<PresetPane>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetMeta {
    pub id: String,
    pub name: String,
    #[serde(default = "default_version")]
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub author: String,
}

fn default_version() -> String {
    "1.0.0".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetSession {
    pub name: String,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub position: u32,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub tabs: Vec<PresetTab>,
    #[serde(default)]
    pub environments: Vec<PresetEnvironment>,
    #[serde(default)]
    pub tasks: Vec<PresetTask>,
}

fn default_layout_type() -> String {
    crate::layout::LAYOUT_TYPE_TILING.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetTab {
    pub name: String,
    #[serde(default)]
    pub icon: Option<String>,
    /// Optional per-tab working directory (e.g. a worktree tab).
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub position: u32,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default = "default_layout_type")]
    pub layout_type: String,
    #[serde(default)]
    pub layout_document: serde_json::Value,
    /// Inactive engine documents keyed by `layout_type`.
    #[serde(default)]
    pub layout_stash: serde_json::Value,
    #[serde(default)]
    pub panes: Vec<PresetPane>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetPane {
    /// Source pane id, used to remap `layout_document` onto newly created panes.
    #[serde(default)]
    pub id: i32,
    pub kind: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub extra: Option<String>,
    #[serde(default)]
    pub collection: Option<String>,
    /// Snapshot of the pane's collection membership (full collection ids) at
    /// save time. Restored as explicit assignments when the preset is loaded.
    #[serde(default)]
    pub collections: Vec<String>,
    /// Host-owned flags (`{ "minimized": true }`).
    #[serde(default)]
    pub layout_state: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetEnvironment {
    pub name: String,
    #[serde(default)]
    pub variables: Vec<PresetVariable>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetVariable {
    pub key: String,
    #[serde(default)]
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetTask {
    pub name: String,
    #[serde(default)]
    pub script: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub depends: String,
}

impl Preset {
    pub fn new(name: &str, id: &str) -> Self {
        Self {
            preset: PresetMeta {
                id: id.to_string(),
                name: name.to_string(),
                version: "1.0.0".to_string(),
                description: String::new(),
                author: String::new(),
            },
            sessions: Vec::new(),
            tabs: Vec::new(),
            panes: Vec::new(),
        }
    }
}
