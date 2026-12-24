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

/// A named launch variant of a pane. Creating a pane from it stores `params`
/// as the pane's `extra.launch`, the same shape the launch dialog uses.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonVariant {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub description: String,
    /// Launch parameters encoded as a JSON object string.
    #[serde(default)]
    pub params: String,
}

impl AddonVariant {
    /// The variant's launch parameters as JSON. Validated when the manifest is
    /// loaded; an empty or malformed value falls back to an empty object.
    pub fn params_json(&self) -> serde_json::Value {
        if self.params.trim().is_empty() {
            return serde_json::json!({});
        }
        serde_json::from_str(&self.params).unwrap_or_else(|_| serde_json::json!({}))
    }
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
    /// Launch variants offered beside this pane in creation menus.
    #[serde(default)]
    pub variant: Vec<AddonVariant>,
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
    /// Pane name this setting is scoped to; empty means addon-level.
    #[serde(default)]
    pub pane: String,
    /// Accordion section title; empty means the default General section.
    #[serde(default)]
    pub section: String,
    /// Optional labelled group within the section.
    #[serde(default)]
    pub group: String,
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

        for field in &self.config {
            if !field.pane.is_empty() && !self.pane.iter().any(|pane| pane.name == field.pane) {
                return Err(format!(
                    "config '{}' references unknown pane '{}'",
                    field.name, field.pane
                ));
            }
        }

        for pane in &self.pane {
            let mut seen = std::collections::HashSet::new();
            for variant in &pane.variant {
                if variant.id.is_empty() {
                    return Err(format!("pane '{}' has a variant without an id", pane.name));
                }
                if !seen.insert(variant.id.as_str()) {
                    return Err(format!(
                        "pane '{}' declares variant '{}' more than once",
                        pane.name, variant.id
                    ));
                }
                if !variant.params.trim().is_empty() {
                    let parsed: serde_json::Value =
                        serde_json::from_str(&variant.params).map_err(|error| {
                            format!(
                                "pane '{}' variant '{}' has invalid params JSON: {error}",
                                pane.name, variant.id
                            )
                        })?;
                    if !parsed.is_object() {
                        return Err(format!(
                            "pane '{}' variant '{}' params must be a JSON object",
                            pane.name, variant.id
                        ));
                    }
                }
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

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest_with_variants(variants: &str) -> Result<AddonManifest, toml::de::Error> {
        toml::from_str(&format!(
            r#"
id = "com.example.panes"
name = "panes"
version = "1.0.0"
min_zem_protocol_version = 4

[[pane]]
name = "terminal"
icon = "nerd:terminal"
{variants}
"#
        ))
    }

    #[test]
    fn pane_variants_parse_with_json_params() {
        let manifest = manifest_with_variants(
            r#"
[[pane.variant]]
id = "claude"
title = "Claude Code"
icon = "nerd:sparkle"
description = "Run Claude Code"
params = '{"command":"claude"}'
"#,
        )
        .expect("manifest parses");
        let pane = &manifest.pane[0];
        assert_eq!(pane.name, "terminal");
        assert_eq!(pane.variant.len(), 1);
        let variant = &pane.variant[0];
        assert_eq!(variant.id, "claude");
        assert_eq!(variant.title, "Claude Code");
        assert_eq!(variant.icon, "nerd:sparkle");
        assert_eq!(variant.description, "Run Claude Code");
        assert_eq!(
            variant.params_json(),
            serde_json::json!({ "command": "claude" })
        );
    }

    #[test]
    fn manifest_without_variants_still_parses() {
        let manifest = manifest_with_variants("").expect("manifest parses");
        assert!(manifest.pane[0].variant.is_empty());
    }

    #[test]
    fn variant_validation_rejects_bad_params_and_duplicates() {
        let bad_params = manifest_with_variants(
            r#"
[[pane.variant]]
id = "broken"
title = "Broken"
params = "not json"
"#,
        )
        .expect("manifest parses");
        assert!(bad_params
            .validate_compatibility()
            .unwrap_err()
            .contains("invalid params JSON"));

        let non_object = manifest_with_variants(
            r#"
[[pane.variant]]
id = "list"
title = "List"
params = "[1, 2]"
"#,
        )
        .expect("manifest parses");
        assert!(non_object
            .validate_compatibility()
            .unwrap_err()
            .contains("must be a JSON object"));

        let duplicate = manifest_with_variants(
            r#"
[[pane.variant]]
id = "same"
title = "One"

[[pane.variant]]
id = "same"
title = "Two"
"#,
        )
        .expect("manifest parses");
        assert!(duplicate
            .validate_compatibility()
            .unwrap_err()
            .contains("more than once"));
    }
}
