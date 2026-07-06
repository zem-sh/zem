use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Preset {
    pub preset: PresetMeta,
    #[serde(default)]
    pub sessions: Vec<PresetSession>,
    #[serde(default)]
    pub workspaces: Vec<PresetWorkspace>,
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
    pub workspaces: Vec<PresetWorkspace>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetWorkspace {
    pub name: String,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetTab {
    pub name: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub position: u32,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub panes: Vec<PresetPane>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetPane {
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
    pub width: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub position: u32,
    #[serde(default)]
    pub column_idx: u32,
    #[serde(default)]
    pub row_idx: u32,
    #[serde(default)]
    pub extra: Option<String>,
    #[serde(default)]
    pub collection: Option<String>,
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
    pub command: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub depends: String,
}

impl Preset {
    pub fn new_session(name: &str, id: &str) -> Self {
        Self {
            preset: PresetMeta {
                id: id.to_string(),
                name: name.to_string(),
                version: "1.0.0".to_string(),
                description: String::new(),
                author: String::new(),
            },
            sessions: Vec::new(),
            workspaces: Vec::new(),
            tabs: Vec::new(),
            panes: Vec::new(),
        }
    }
}
