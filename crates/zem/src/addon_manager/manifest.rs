use semver::Version;
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub(crate) const MANIFEST_FILE: &str = "manifest.toml";
const DEFAULT_EXECUTABLE: &str = "addon";

pub const CAPABILITY_WORKSPACE_CREATE_SESSION: &str = "workspace.create_session";
pub const CAPABILITY_WORKSPACE_CREATE_TAB: &str = "workspace.create_tab";
pub const HOST_CAPABILITIES: &[&str] = &[
    "notification.unfocused",
    CAPABILITY_WORKSPACE_CREATE_SESSION,
    CAPABILITY_WORKSPACE_CREATE_TAB,
];

/// Whether an addon operation or action is a read-only query or a mutation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum OperationKind {
    Query,
    Mutation,
}

/// Where a top-level add-on operation runs. Pane operations are always
/// pane-scoped and are not represented by this enum.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OperationScope {
    Server,
    Session,
}

impl OperationScope {
    pub fn as_str(self) -> &'static str {
        match self {
            OperationScope::Server => "server",
            OperationScope::Session => "session",
        }
    }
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

/// Input control a client should render for an operation parameter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OperationParamType {
    #[default]
    String,
    Textarea,
    Number,
    Integer,
    Boolean,
    Select,
    Path,
}

impl OperationParamType {
    pub fn as_str(self) -> &'static str {
        match self {
            OperationParamType::String => "string",
            OperationParamType::Textarea => "textarea",
            OperationParamType::Number => "number",
            OperationParamType::Integer => "integer",
            OperationParamType::Boolean => "boolean",
            OperationParamType::Select => "select",
            OperationParamType::Path => "path",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonOperationParamChoice {
    pub value: String,
    #[serde(default)]
    pub label: String,
}

/// Declarative input description for an operation parameter. Clients may use
/// it to render a form instead of a raw JSON editor; the host does not use it
/// for validation or coercion.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonOperationParam {
    pub name: String,
    #[serde(rename = "type", default)]
    pub param_type: OperationParamType,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub required: bool,
    /// Default value encoded as a string (`"true"`/`"false"` for booleans).
    #[serde(default)]
    pub default: String,
    #[serde(default)]
    pub placeholder: String,
    #[serde(default)]
    pub choice: Vec<AddonOperationParamChoice>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonOperation {
    pub name: String,
    pub requires_instance: bool,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub params: Vec<AddonOperationParam>,
}

/// A pane-independent operation declared at the addon level.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AddonBackendOperation {
    pub name: String,
    pub scope: OperationScope,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub params: Vec<AddonOperationParam>,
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
pub struct AddonStatus {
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
    /// Default placement when first enabled (e.g. `statusbar-left`,
    /// `statusbar-right`). Empty means hidden until the user places it
    /// explicitly.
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

fn validate_operation_params(label: &str, params: &[AddonOperationParam]) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for param in params {
        if param.name.trim().is_empty() {
            return Err(format!("{label} has a parameter without a name"));
        }
        if !seen.insert(param.name.as_str()) {
            return Err(format!(
                "{label} declares parameter '{}' more than once",
                param.name
            ));
        }
        if param.param_type == OperationParamType::Select {
            if param.choice.is_empty() {
                return Err(format!(
                    "{label} parameter '{}' is a select without choices",
                    param.name
                ));
            }
            if param
                .choice
                .iter()
                .any(|choice| choice.value.trim().is_empty())
            {
                return Err(format!(
                    "{label} parameter '{}' has a choice with an empty value",
                    param.name
                ));
            }
        }
        if !param.default.is_empty() {
            let valid = match param.param_type {
                OperationParamType::String
                | OperationParamType::Textarea
                | OperationParamType::Path => true,
                OperationParamType::Number => param.default.parse::<f64>().is_ok(),
                OperationParamType::Integer => param.default.parse::<i64>().is_ok(),
                OperationParamType::Boolean => {
                    matches!(param.default.as_str(), "true" | "false")
                }
                OperationParamType::Select => param
                    .choice
                    .iter()
                    .any(|choice| choice.value == param.default),
            };
            if !valid {
                return Err(format!(
                    "{label} parameter '{}' has invalid default '{}' for type '{}'",
                    param.name,
                    param.default,
                    param.param_type.as_str()
                ));
            }
        }
    }
    Ok(())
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
    pub query: Vec<AddonBackendOperation>,
    #[serde(default)]
    pub mutation: Vec<AddonBackendOperation>,
    #[serde(default)]
    pub pane: Vec<AddonPane>,
    #[serde(default)]
    pub layout: Vec<AddonLayout>,
    #[serde(default)]
    pub collection: Vec<AddonCollection>,
    #[serde(default)]
    pub event: Vec<AddonEvent>,
    #[serde(default)]
    pub status: Vec<AddonStatus>,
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

        let mut backend_identities = std::collections::HashSet::new();
        for (kind, operations) in [
            (OperationKind::Query, &self.query),
            (OperationKind::Mutation, &self.mutation),
        ] {
            for operation in operations {
                if operation.name.trim().is_empty() {
                    return Err(format!(
                        "{} declaration has an empty operation name",
                        kind.as_str()
                    ));
                }
                if !backend_identities.insert((kind, operation.scope, operation.name.as_str())) {
                    return Err(format!(
                        "{} '{}' is declared more than once in scope '{}'",
                        kind.as_str(),
                        operation.name,
                        operation.scope.as_str()
                    ));
                }
                validate_operation_params(
                    &format!(
                        "{} '{}' (scope '{}')",
                        kind.as_str(),
                        operation.name,
                        operation.scope.as_str()
                    ),
                    &operation.params,
                )?;
            }
        }

        let mut pane_names = std::collections::HashSet::new();
        let mut pane_identities = std::collections::HashSet::new();
        for pane in &self.pane {
            if pane.name.trim().is_empty() {
                return Err("pane declaration has an empty name".to_string());
            }
            if !pane_names.insert(pane.name.as_str()) {
                return Err(format!("pane '{}' is declared more than once", pane.name));
            }
            for (kind, operations) in [
                (OperationKind::Query, &pane.query),
                (OperationKind::Mutation, &pane.mutation),
            ] {
                for operation in operations {
                    if operation.name.trim().is_empty() {
                        return Err(format!(
                            "pane '{}' {} declaration has an empty operation name",
                            pane.name,
                            kind.as_str()
                        ));
                    }
                    if !pane_identities.insert((
                        kind.as_str(),
                        pane.name.as_str(),
                        operation.name.as_str(),
                    )) {
                        return Err(format!(
                            "pane '{}' {} '{}' is declared more than once",
                            pane.name,
                            kind.as_str(),
                            operation.name
                        ));
                    }
                    validate_operation_params(
                        &format!(
                            "pane '{}' {} '{}'",
                            pane.name,
                            kind.as_str(),
                            operation.name
                        ),
                        &operation.params,
                    )?;
                }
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
    fn checked_in_base_manifest_parses_and_validates() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../manifest.toml");
        if !path.exists() {
            return;
        }
        let mut manifest =
            AddonManifest::load(path.parent().unwrap()).expect("base manifest loads");
        manifest
            .validate_compatibility()
            .expect("base manifest validates");
        assert!(!manifest.pane.is_empty());
        assert!(manifest.pane.iter().all(|pane| pane
            .query
            .iter()
            .chain(pane.mutation.iter())
            .all(|operation| !operation.name.is_empty())));
        for name in ["repository_status", "repository_branches"] {
            assert!(
                manifest.query.iter().any(|operation| operation.name == name
                    && operation.scope == OperationScope::Session),
                "base manifest missing session query {name}"
            );
        }
        assert!(manifest.mutation.iter().any(|operation| {
            operation.name == "create_worktree" && operation.scope == OperationScope::Session
        }));
        let worktree = manifest
            .mutation
            .iter()
            .find(|operation| operation.name == "create_worktree")
            .expect("worktree mutation present");
        let path = worktree
            .params
            .iter()
            .find(|param| param.name == "path")
            .expect("worktree path parameter present");
        assert!(!path.required);
        assert_eq!(path.param_type, OperationParamType::Path);
        assert!(worktree
            .params
            .iter()
            .any(|param| param.name == "branch" && param.required));
        assert!(manifest
            .required_zem_capabilities
            .iter()
            .any(|capability| capability == CAPABILITY_WORKSPACE_CREATE_TAB));
    }

    #[test]
    fn top_level_operations_parse_and_validate_shared_names_across_scopes() {
        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[query]]
name = "status"
scope = "server"

[[query]]
name = "status"
scope = "session"

[[mutation]]
name = "refresh"
scope = "server"

[[pane]]
name = "repo"

[[pane.query]]
name = "status"
requires_instance = true

[[pane.query]]
name = "kind_only"
requires_instance = false
"#,
        )
        .expect("manifest parses");
        assert_eq!(manifest.query.len(), 2);
        assert_eq!(manifest.mutation.len(), 1);
        assert_eq!(manifest.query[0].scope, OperationScope::Server);
        assert!(!manifest.pane[0].query[1].requires_instance);
        manifest.validate_compatibility().unwrap();
    }

    #[test]
    fn duplicate_operation_identities_are_rejected() {
        let backend: AddonManifest = toml::from_str(
            r#"
id = "com.example.dup"
name = "dup"
version = "1.0.0"

[[query]]
name = "status"
scope = "server"

[[query]]
name = "status"
scope = "server"
"#,
        )
        .expect("manifest parses");
        assert!(backend
            .validate_compatibility()
            .unwrap_err()
            .contains("more than once"));

        let pane: AddonManifest = toml::from_str(
            r#"
id = "com.example.dup"
name = "dup"
version = "1.0.0"

[[pane]]
name = "repo"

[[pane.mutation]]
name = "save"
requires_instance = true

[[pane.mutation]]
name = "save"
requires_instance = false
"#,
        )
        .expect("manifest parses");
        assert!(pane
            .validate_compatibility()
            .unwrap_err()
            .contains("more than once"));
    }

    #[test]
    fn pane_operations_require_requires_instance() {
        let manifest = r#"
id = "com.example.legacy"
name = "legacy"
version = "1.0.0"

[[pane]]
name = "repo"

[[pane.query]]
name = "status"
"#;
        let error = toml::from_str::<AddonManifest>(manifest).unwrap_err();
        assert!(error.to_string().contains("requires_instance"));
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

    #[test]
    fn operation_params_parse_and_validate_types_defaults_and_choices() {
        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.ops"
name = "ops"
version = "1.0.0"

[[mutation]]
name = "create_worktree"
scope = "server"

[[mutation.params]]
name = "path"
type = "string"
title = "Worktree path"
required = true

[[mutation.params]]
name = "mode"
type = "select"
default = "worktree"

[[mutation.params.choice]]
value = "worktree"
label = "Worktree"

[[mutation.params.choice]]
value = "clone"

[[mutation.params]]
name = "force"
type = "boolean"
default = "false"
"#,
        )
        .expect("manifest parses");
        manifest
            .validate_compatibility()
            .expect("manifest validates");
        let params = &manifest.mutation[0].params;
        assert_eq!(params.len(), 3);
        assert!(params[0].required);
        assert_eq!(params[0].param_type, OperationParamType::String);
        assert_eq!(params[1].param_type, OperationParamType::Select);
        assert_eq!(params[1].choice[1].value, "clone");
        assert_eq!(params[2].param_type, OperationParamType::Boolean);

        for (fragment, expected) in [
            (
                "[[mutation.params]]\nname = \"mode\"\ntype = \"select\"\n",
                "select without choices",
            ),
            (
                "[[mutation.params]]\nname = \"count\"\ntype = \"integer\"\ndefault = \"1.5\"\n",
                "invalid default",
            ),
            (
                "[[mutation.params]]\nname = \"same\"\ntype = \"string\"\n\n[[mutation.params]]\nname = \"same\"\ntype = \"string\"\n",
                "more than once",
            ),
        ] {
            let invalid: AddonManifest = toml::from_str(&format!(
                "id = \"com.example.ops\"\nname = \"ops\"\nversion = \"1.0.0\"\n\n[[mutation]]\nname = \"sample\"\nscope = \"server\"\n\n{fragment}"
            ))
            .expect("manifest parses");
            assert!(
                invalid
                    .validate_compatibility()
                    .unwrap_err()
                    .contains(expected),
                "expected error containing {expected:?}"
            );
        }
    }
}
