/// Runtime state for a rendered action item (view + optional badge/action).
pub struct RuntimeAction {
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub action: Option<serde_json::Value>,
}

/// Static metadata about an addon command surfaced to the frontend.
pub struct CommandInfo {
    pub name: String,
    pub read_only: bool,
    pub description: String,
    pub pane: String,
    pub title: String,
    pub icon: String,
    pub options: Vec<CommandOption>,
}

pub struct CommandOption {
    pub name: String,
    pub label: String,
    pub r#type: String,
    pub default_value: String,
    pub choices: Vec<CommandOptionChoice>,
}

pub struct CommandOptionChoice {
    pub value: String,
    pub label: String,
}

pub struct EventInfo {
    pub event_type: String,
}

pub struct ActionInfo {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub action: String,
    pub view: Vec<StatusElement>,
    pub options_json: String,
    pub badge: Option<StatusBadge>,
    pub ui_action: Option<serde_json::Value>,
}

pub struct StatusElement {
    pub element_type: String,
    pub value: String,
    pub color: String,
}

pub struct StatusBadge {
    pub value: String,
    pub color: String,
}

pub struct AddonInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub commands: Vec<CommandInfo>,
    pub collections: Vec<(String, String)>,
    pub panes: Vec<String>,
    pub events: Vec<EventInfo>,
    pub actions: Vec<ActionInfo>,
    pub config: Vec<ConfigFieldInfo>,
    pub keybindings: Vec<KeybindingInfo>,
}

pub struct KeybindingInfo {
    pub id: String,
    pub keys: String,
    pub command: String,
    pub pane: String,
    pub description: String,
    pub scope: String,
    pub group: String,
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
