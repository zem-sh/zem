use serde::Deserialize;
use std::path::Path;

#[derive(Debug, Clone, Deserialize)]
pub struct AddonManifest {
    pub addon: AddonMetadata,
    #[serde(default)]
    pub commands: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddonMetadata {
    pub name: String,
    pub kind: String,
    pub version: String,
    pub executable: String,
    #[serde(default)]
    pub description: String,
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
