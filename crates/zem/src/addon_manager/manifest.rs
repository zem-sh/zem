use semver::Version;
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub(crate) const MANIFEST_FILE: &str = "manifest.toml";
const DEFAULT_EXECUTABLE: &str = "addon";

pub const HOST_CAPABILITIES: &[&str] = &["notification.unfocused"];

/// Whether an addon operation or action is a read-only query or a mutation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OperationKind {
    Query,
    Mutation,
}

impl OperationKind {
    pub fn as_str(self) -> &'static str {
        match self {
            OperationKind::Query => "query",
            OperationKind::Mutation => "mutation",
        }
    }
}

impl Default for OperationKind {
    fn default() -> Self {
        OperationKind::Mutation
    }
}

impl<'de> serde::Deserialize<'de> for OperationKind {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let s = String::deserialize(deserializer)?;
        match s.as_str() {
            "query" => Ok(OperationKind::Query),
            "mutation" => Ok(OperationKind::Mutation),
            other => Err(serde::de::Error::custom(format!(
                "invalid operation kind '{}' (expected 'query' or 'mutation')",
                other
            ))),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonOperation {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonPane {
    /// Pane name, unique within its addon. The pane's identity is
    /// [`AddonPane::id`], not this name.
    pub name: String,
    /// Default icon for new panes of this kind, in the client's icon format
    /// (e.g. `nerd:terminal`, `emoji:📝`). Empty means the pane has no
    /// default icon.
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub collection: Option<String>,
    /// Whether this pane serves a local origin: the client hands it the
    /// requests its iframe makes, and the pane's addon answers them. The
    /// client needs no knowledge of the pane beyond this; the addon's
    /// `min_zem_protocol_version` is what asks for a client that has the
    /// capability at all.
    #[serde(default)]
    pub serves_origin: bool,
    #[serde(default)]
    pub query: Vec<AddonOperation>,
    #[serde(default)]
    pub mutation: Vec<AddonOperation>,
}

impl AddonPane {
    /// Canonical pane id: `<addon id>:<pane name>`, e.g. `sh.zem.base:terminal`.
    /// Pane names alone are only unique within an addon, so every pane-facing
    /// surface — the catalog, stored panes, presets and addon dispatch — uses
    /// this id.
    pub fn id(&self, addon_id: &str) -> String {
        crate::types::pane_id(addon_id, &self.name)
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonLayout {
    /// Layout name, unique within its addon. The engine id is
    /// `<addon id>:<name>`, e.g. `com.example.wm:i3`.
    pub name: String,
    #[serde(default)]
    pub title: String,
}

impl AddonLayout {
    pub fn id(&self, addon_id: &str) -> String {
        crate::types::pane_id(addon_id, &self.name)
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonCollection {
    pub id: String,
    #[serde(default)]
    pub name: String,
    /// Initial enabled state when first registered. User toggles persist.
    #[serde(default = "default_collection_enabled")]
    pub default_enabled: bool,
}

fn default_collection_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonEvent {
    #[serde(rename = "type")]
    pub event_type: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonAction {
    pub id: String,
    #[serde(default)]
    pub executable: bool,
    #[serde(default = "default_requires_write")]
    pub requires_write: bool,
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
#[serde(deny_unknown_fields)]
pub struct AddonConfigChoice {
    pub value: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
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

fn default_requires_write() -> bool {
    true
}

fn default_config_type() -> String {
    "string".to_string()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub author: String,
    /// Source repository (e.g. `https://github.com/owner/repo`) from the addon
    /// declaration; absent on older manifests.
    #[serde(default)]
    pub repository: String,
    #[serde(default)]
    pub homepage: String,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub min_zem_version: String,
    #[serde(default)]
    pub min_zem_protocol_version: u32,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub required_zem_capabilities: Vec<String>,
    #[serde(default)]
    pub pane: Vec<AddonPane>,
    #[serde(default)]
    pub layout: Vec<AddonLayout>,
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

    /// Validate manifest requirements against this Zem build before install
    /// or process launch. Empty fields preserve compatibility with older
    /// manifests that did not declare requirements.
    pub fn validate_compatibility(&self) -> Result<(), String> {
        let current = Version::parse(env!("CARGO_PKG_VERSION"))
            .expect("CARGO_PKG_VERSION is a valid semver version");
        if !self.min_zem_version.is_empty() {
            let minimum = Version::parse(&self.min_zem_version).map_err(|error| {
                format!(
                    "invalid min_zem_version '{}': {error}",
                    self.min_zem_version
                )
            })?;
            if current < minimum {
                return Err(format!(
                    "requires Zem >= {}, current version is {}",
                    minimum, current
                ));
            }
        }

        if self.min_zem_protocol_version > zem_addon_protocol::ADDON_PROTOCOL_VERSION {
            return Err(format!(
                "requires addon protocol version {}, current version is {}",
                self.min_zem_protocol_version,
                zem_addon_protocol::ADDON_PROTOCOL_VERSION
            ));
        }

        let platform = std::env::consts::OS;
        if !self.platforms.is_empty() && !self.platforms.iter().any(|value| value == platform) {
            return Err(format!(
                "does not support platform '{}'; supported platforms: {}",
                platform,
                self.platforms.join(", ")
            ));
        }

        for required in &self.required_zem_capabilities {
            if !HOST_CAPABILITIES.contains(&required.as_str()) {
                return Err(format!(
                    "requires unsupported Zem capability '{}'; supported capabilities: {}",
                    required,
                    HOST_CAPABILITIES.join(", ")
                ));
            }
        }
        Ok(())
    }

    pub fn short_key(&self) -> &str {
        self.id.rsplit('.').next().unwrap_or(&self.id)
    }

    pub fn executable_path(&self, base_dir: &Path) -> PathBuf {
        base_dir.join(DEFAULT_EXECUTABLE)
    }
}
