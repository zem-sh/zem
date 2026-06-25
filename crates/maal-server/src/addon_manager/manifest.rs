use std::collections::HashMap;
use std::path::Path;

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct AddonManifest {
    pub addon: AddonMetadata,
    #[serde(default)]
    pub commands: HashMap<String, CommandConfig>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonMetadata {
    pub name: String,
    pub kind: String,
    pub version: String,
    pub executable: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub hooks: Vec<String>,
    #[serde(default)]
    pub db_tables: Vec<String>,
    #[serde(default = "default_db_access")]
    pub db_access: String,
}

fn default_db_access() -> String {
    "none".to_string()
}

#[derive(Debug, Clone, Deserialize)]
pub struct CommandConfig {
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub streaming: bool,
}

impl AddonManifest {
    pub fn load(dir: &Path) -> Result<Self, String> {
        let toml_path = dir.join("addon.toml");
        let content = std::fs::read_to_string(&toml_path)
            .map_err(|e| format!("failed to read {}: {}", toml_path.display(), e))?;
        let manifest: AddonManifest = toml::from_str(&content)
            .map_err(|e| format!("failed to parse {}: {}", toml_path.display(), e))?;
        Ok(manifest)
    }

    pub fn executable_path(&self, base_dir: &Path) -> std::path::PathBuf {
        let exec = &self.addon.executable;
        if exec.starts_with('/') {
            std::path::PathBuf::from(exec)
        } else {
            base_dir.join(exec)
        }
    }
}
