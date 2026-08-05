use serde::Deserialize;
use std::path::{Path, PathBuf};

const MANIFEST_FILE: &str = "manifest.toml";
const DEFAULT_EXECUTABLE: &str = "addon";

#[derive(Debug, Clone, Deserialize)]
pub struct AddonCommandOptionChoice {
    pub value: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonCommandOption {
    pub name: String,
    #[serde(default)]
    pub label: String,
    #[serde(default = "default_option_type")]
    pub r#type: String,
    #[serde(default)]
    pub default: String,
    #[serde(default)]
    pub choice: Vec<AddonCommandOptionChoice>,
}

fn default_option_type() -> String {
    "string".to_string()
}

/// Whether an addon command or action is a read-only query or a mutation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CommandKind {
    Query,
    Mutation,
}

impl CommandKind {
    pub fn as_str(self) -> &'static str {
        match self {
            CommandKind::Query => "query",
            CommandKind::Mutation => "mutation",
        }
    }
}

impl Default for CommandKind {
    fn default() -> Self {
        CommandKind::Mutation
    }
}

impl<'de> serde::Deserialize<'de> for CommandKind {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let s = String::deserialize(deserializer)?;
        match s.as_str() {
            "query" => Ok(CommandKind::Query),
            "mutation" => Ok(CommandKind::Mutation),
            other => Err(serde::de::Error::custom(format!(
                "invalid command kind '{}' (expected 'query' or 'mutation')",
                other
            ))),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonCommand {
    pub name: String,
    #[serde(default)]
    pub kind: CommandKind,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub option: Vec<AddonCommandOption>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonPane {
    pub name: String,
    #[serde(default)]
    pub collection: Option<String>,
    #[serde(default)]
    pub command: Vec<AddonCommand>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonCollection {
    pub id: String,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonEvent {
    #[serde(rename = "type")]
    pub event_type: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonAction {
    pub id: String,
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    pub kind: CommandKind,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub description: String,
    /// Default placement when first enabled (e.g. `sidebar`, `statusbar-left`,
    /// `tabbar`). Empty means hidden until the user places it explicitly.
    #[serde(default)]
    pub location: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonConfigChoice {
    pub value: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonConfigField {
    pub name: String,
    #[serde(default)]
    pub label: String,
    #[serde(default = "default_config_type")]
    pub r#type: String,
    #[serde(default)]
    pub default: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub choice: Vec<AddonConfigChoice>,
}

fn default_config_type() -> String {
    "string".to_string()
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub homepage: String,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub min_zem_version: String,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub pane: Vec<AddonPane>,
    #[serde(default)]
    pub collection: Vec<AddonCollection>,
    #[serde(default)]
    pub event: Vec<AddonEvent>,
    #[serde(default)]
    pub action: Vec<AddonAction>,
    #[serde(default)]
    pub config: Vec<AddonConfigField>,
}

impl AddonManifest {
    pub fn load(dir: &Path) -> Result<Self, String> {
        let toml_path = dir.join(MANIFEST_FILE);
        let content = std::fs::read_to_string(&toml_path)
            .map_err(|e| format!("failed to read {}: {}", toml_path.display(), e))?;
        let manifest: AddonManifest = toml::from_str(&content)
            .map_err(|e| format!("failed to parse {}: {}", toml_path.display(), e))?;
        Ok(manifest)
    }

    pub fn short_key(&self) -> &str {
        self.id.rsplit('.').next().unwrap_or(&self.id)
    }

    pub fn executable_path(&self, base_dir: &Path) -> PathBuf {
        base_dir.join(DEFAULT_EXECUTABLE)
    }

    pub fn is_core(&self) -> bool {
        self.id.starts_with("com.zem.")
    }
}
