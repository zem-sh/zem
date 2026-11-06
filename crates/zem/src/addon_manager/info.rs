/// Runtime state for a rendered action item (view + optional badge/action).
pub struct RuntimeAction {
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub action: Option<serde_json::Value>,
}

use super::manifest::OperationKind;

/// Static metadata about a pane query or mutation surfaced to the frontend.
pub struct OperationInfo {
    pub name: String,
    pub kind: OperationKind,
    pub description: String,
    pub pane: String,
    pub title: String,
    pub icon: String,
}

pub struct EventInfo {
    pub event_type: String,
}

pub struct ActionInfo {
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

/// A pane an addon provides, addressed by its canonical id.
#[derive(Debug, Clone, serde::Serialize)]
pub struct AddonPaneInfo {
    pub id: String,
    pub name: String,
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
    pub actions: Vec<ActionInfo>,
    pub config: Vec<ConfigFieldInfo>,
}

pub struct ConfigFieldInfo {
    pub name: String,
    pub label: String,
    pub field_type: String,
    pub default_value: String,
    pub description: String,
    pub choices: Vec<ConfigFieldChoiceInfo>,
}

pub struct ConfigFieldChoiceInfo {
    pub value: String,
    pub label: String,
}
