/// Runtime state for a rendered status item (view + optional badge/ui action).
pub struct RuntimeStatus {
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub ui_action: Option<serde_json::Value>,
}

use super::manifest::OperationKind;

/// Declarative input metadata for an operation parameter surfaced to clients.
pub struct OperationParamChoiceInfo {
    pub value: String,
    pub label: String,
}

pub struct OperationParamInfo {
    pub name: String,
    /// `string`, `textarea`, `number`, `integer`, `boolean`, `select`, or `path`.
    pub param_type: String,
    pub title: String,
    pub description: String,
    pub required: bool,
    pub default: String,
    pub placeholder: String,
    pub choices: Vec<OperationParamChoiceInfo>,
}

/// Static metadata about an add-on operation surfaced to clients.
pub struct OperationInfo {
    pub name: String,
    pub kind: OperationKind,
    pub description: String,
    /// `server`, `session`, or `pane`.
    pub scope: String,
    /// Qualified pane identity for pane operations; empty for top-level operations.
    pub pane: String,
    /// Present for pane operations only.
    pub requires_instance: Option<bool>,
    pub title: String,
    pub icon: String,
    pub params: Vec<OperationParamInfo>,
}

pub struct EventInfo {
    pub event_type: String,
}

pub struct StatusInfo {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub requires_write: bool,
    pub location: String,
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub ui_action: Option<serde_json::Value>,
    pub executable: bool,
}

pub struct StatusElement {
    pub element_type: String,
    pub value: String,
    pub color: String,
    /// Optional per-element payload forwarded verbatim to the client (e.g.
    /// `{"pane_id": 42}` so a status-bar element can act on a specific pane).
    pub data: Option<serde_json::Value>,
}

pub struct StatusBadge {
    pub value: String,
    pub color: String,
}

/// A launch variant of a pane, surfaced to creation menus and the command
/// palette. `params` are stored as `extra.launch` on the created pane.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AddonVariantInfo {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "empty_params")]
    pub params: serde_json::Value,
}

fn empty_params() -> serde_json::Value {
    serde_json::json!({})
}

/// User variant configuration kept in an addon's settings under
/// `pane_variants`. `disabled` removes addon-managed variant ids per pane;
/// `custom` appends user-defined variants per pane.
#[derive(Debug, Clone, Default, serde::Deserialize)]
struct PaneVariantConfig {
    #[serde(default)]
    disabled: std::collections::HashMap<String, Vec<String>>,
    #[serde(default)]
    custom: std::collections::HashMap<String, Vec<AddonVariantInfo>>,
}

/// Apply the variant configuration stored in an addon's settings to that
/// addon's catalog panes. Malformed configuration is ignored.
pub fn apply_variant_config(panes: &mut [AddonPaneInfo], settings: &serde_json::Value) {
    let Some(raw) = settings.get("pane_variants") else {
        return;
    };
    let Ok(config) = serde_json::from_value::<PaneVariantConfig>(raw.clone()) else {
        return;
    };
    for pane in panes.iter_mut() {
        if let Some(disabled) = config.disabled.get(&pane.id) {
            pane.variants
                .retain(|variant| !disabled.iter().any(|id| id == &variant.id));
        }
        if let Some(custom) = config.custom.get(&pane.id) {
            for mut variant in custom.clone() {
                if variant.id.is_empty() {
                    continue;
                }
                if variant.title.is_empty() {
                    variant.title = variant.id.clone();
                }
                pane.variants.push(variant);
            }
        }
    }
}

/// A pane an addon provides, addressed by its canonical id.
#[derive(Debug, Clone, serde::Serialize)]
pub struct AddonPaneInfo {
    pub id: String,
    pub name: String,
    pub variants: Vec<AddonVariantInfo>,
}

pub struct AddonInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub operations: Vec<OperationInfo>,
    pub collections: Vec<(String, String)>,
    pub panes: Vec<AddonPaneInfo>,
    pub events: Vec<EventInfo>,
    pub statuses: Vec<StatusInfo>,
    pub config: Vec<ConfigFieldInfo>,
}

pub struct ConfigFieldInfo {
    pub name: String,
    pub label: String,
    pub field_type: String,
    pub default_value: String,
    pub description: String,
    /// Qualified pane id this setting belongs to; empty means addon-level.
    pub pane: String,
    /// Accordion section title; empty means General.
    pub section: String,
    /// Optional labelled group inside the section.
    pub group: String,
    pub choices: Vec<ConfigFieldChoiceInfo>,
}

pub struct ConfigFieldChoiceInfo {
    pub value: String,
    pub label: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog() -> Vec<AddonPaneInfo> {
        vec![AddonPaneInfo {
            id: "sh.zem.base:terminal".into(),
            name: "terminal".into(),
            variants: vec![
                AddonVariantInfo {
                    id: "claude".into(),
                    title: "Claude Code".into(),
                    icon: "nerd:robot".into(),
                    description: String::new(),
                    params: serde_json::json!({ "command": "claude" }),
                },
                AddonVariantInfo {
                    id: "grok".into(),
                    title: "Grok".into(),
                    icon: "nerd:robot".into(),
                    description: String::new(),
                    params: serde_json::json!({ "command": "grok" }),
                },
            ],
        }]
    }

    #[test]
    fn disabled_addon_variants_are_removed_and_custom_ones_appended() {
        let mut panes = catalog();
        let settings = serde_json::json!({
            "pane_variants": {
                "disabled": { "sh.zem.base:terminal": ["grok"] },
                "custom": {
                    "sh.zem.base:terminal": [{
                        "id": "custom:1",
                        "title": "My Agent",
                        "icon": "nerd:robot",
                        "description": "Runs my agent",
                        "params": { "command": "my-agent" }
                    }]
                }
            }
        });
        apply_variant_config(&mut panes, &settings);
        let ids: Vec<&str> = panes[0].variants.iter().map(|v| v.id.as_str()).collect();
        assert_eq!(ids, vec!["claude", "custom:1"]);
        assert_eq!(panes[0].variants[1].title, "My Agent");
        assert_eq!(panes[0].variants[1].params["command"], "my-agent");
    }

    #[test]
    fn custom_variant_without_title_falls_back_to_id() {
        let mut panes = catalog();
        let settings = serde_json::json!({
            "pane_variants": {
                "custom": {
                    "sh.zem.base:terminal": [{ "id": "custom:untitled" }]
                }
            }
        });
        apply_variant_config(&mut panes, &settings);
        let last = panes[0].variants.last().unwrap();
        assert_eq!(last.title, "custom:untitled");
        assert_eq!(last.params, serde_json::json!({}));
    }

    #[test]
    fn malformed_variant_config_is_ignored() {
        let mut panes = catalog();
        apply_variant_config(
            &mut panes,
            &serde_json::json!({ "pane_variants": "not-an-object" }),
        );
        assert_eq!(panes[0].variants.len(), 2);
    }
}
