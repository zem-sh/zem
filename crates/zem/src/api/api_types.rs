use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

// ─── Validation Constants ───────────────────────────────────────────────

pub const MAX_NAME_LEN: usize = 256;
pub const MAX_COMMAND_LEN: usize = 8192;
pub const MAX_DESCRIPTION_LEN: usize = 4096;
pub const MAX_VALUE_LEN: usize = 65536;
pub const MAX_BODY_LEN: usize = 16384;

pub fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("name must not be empty".into());
    }
    if name.len() > MAX_NAME_LEN {
        return Err(format!("name exceeds maximum length of {}", MAX_NAME_LEN));
    }
    Ok(())
}

pub fn validate_command(cmd: &str) -> Result<(), String> {
    if cmd.is_empty() {
        return Err("command must not be empty".into());
    }
    if cmd.len() > MAX_COMMAND_LEN {
        return Err(format!(
            "command exceeds maximum length of {}",
            MAX_COMMAND_LEN
        ));
    }
    Ok(())
}

pub fn validate_optional_string(
    val: Option<&str>,
    field: &str,
    max_len: usize,
) -> Result<(), String> {
    if let Some(v) = val {
        if v.len() > max_len {
            return Err(format!("{} exceeds maximum length of {}", field, max_len));
        }
    }
    Ok(())
}

// ─── Generic Response Wrappers ─────────────────────────────────────────────

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ApiResponse<T> {
    pub data: T,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ListResponse<T> {
    pub items: Vec<T>,
}

// ─── Project ─────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateProjectBody {
    pub name: String,
    pub cwd: Option<String>,
    pub base_directory: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub workspace_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateProjectBody {
    pub name: Option<String>,
    pub cwd: Option<String>,
    pub base_directory: Option<String>,
    pub icon: Option<String>,
    /// Empty string clears the color back to the default background.
    pub color: Option<String>,
    pub pinned: Option<bool>,
    pub active_environment_id: Option<i32>,
}

// ─── Tab ───────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateTabBody {
    pub project_id: i32,
    pub name: String,
    pub icon: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateTabBody {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub position: Option<u32>,
    pub pinned: Option<bool>,
}

// ─── Pane ──────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct UpdatePaneBody {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub cwd: Option<String>,
    pub status: Option<String>,
    pub extra: Option<String>,
    pub collection: Option<String>,
    pub pinned: Option<bool>,
}

// ─── Task ──────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct AddTaskBody {
    pub name: String,
    pub command: String,
    pub description: Option<String>,
    pub depends: Option<Vec<String>>,
    pub allowed_runners: Option<Vec<String>>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateTaskBody {
    pub command: Option<String>,
    pub description: Option<String>,
    pub depends: Option<Vec<String>>,
    pub allowed_runners: Option<Vec<String>>,
}

#[derive(Deserialize, ToSchema)]
pub struct RunTaskBody {
    pub user_id: String,
}

// ─── Environment ───────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateEnvironmentBody {
    pub name: String,
}

// ─── Variable ──────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct SetVariableBody {
    pub project_id: i32,
    pub key: String,
    pub value: String,
    pub environment: Option<String>,
}

// ─── Notification ──────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct PushNotificationBody {
    pub title: String,
    pub body: String,
    pub level: String,
    pub source: String,
    pub scope_type: Option<String>,
    pub scope_id: Option<i32>,
    pub for_user: Option<Vec<String>>,
    pub silent: Option<bool>,
    pub action: Option<String>,
}

// ─── User ──────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct SetFocusBody {
    pub focused_project_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct AddUserBody {
    pub username: String,
    pub role: Option<String>,
}

// ─── Addon ─────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct InstallAddonBody {
    pub source: String,
}

#[derive(Deserialize, ToSchema)]
pub struct ExecuteAddonOperationBody {
    pub params: Option<String>,
    pub pane_id: Option<i32>,
    pub pane: Option<String>,
    /// Workspace the query/mutation runs in. Used to enforce role-based access
    /// (viewers cannot run mutations).
    pub workspace_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct ExecuteAddonActionBody {
    pub params: Option<String>,
    pub pane_id: Option<i32>,
    pub workspace_id: Option<i32>,
}

/// OpenAPI shape of a coded addon error (matching `zem_addon_protocol::AddonError`).
#[derive(ToSchema)]
pub struct AddonErrorBody {
    pub code: u32,
    pub message: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ExecuteAddonOperationResponse {
    pub is_final: bool,
    pub result: String,
    /// A coded error, or `null` when the operation succeeded. `code` is
    /// host-owned (1-9) or add-on authored (>= 100).
    #[schema(value_type = Option<AddonErrorBody>)]
    pub error: Option<crate::addon_manager::AddonError>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateActionBody {
    pub view: Vec<StatusElementBody>,
    pub options_json: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct StatusElementBody {
    pub element_type: String,
    pub value: String,
    pub color: String,
    #[serde(default)]
    pub data: Option<serde_json::Value>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateAddonSettingsBody {
    pub settings: serde_json::Value,
}

// ─── WebSocket Message Types ───────────────────────────────────────────────

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsPaneInput {
    pub pane_id: i32,
    pub data: Vec<u8>,
    pub kind: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsPaneOutput {
    pub pane_id: i32,
    pub data: Vec<u8>,
    pub kind: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsTaskInput {
    pub project_id: i32,
    pub task_name: String,
    pub kind: String,
    pub user_id: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsTaskOutput {
    pub project_id: i32,
    pub task_name: String,
    pub kind: String,
    pub data: Vec<u8>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsEvent {
    pub event_type: String,
    pub payload: String,
    pub timestamp: i64,
    pub workspace_id: Option<i32>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsLogRecord {
    pub level: String,
    pub target: String,
    pub message: String,
    pub timestamp: i64,
    pub source: String,
    pub fields: Vec<WsLogField>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsLogField {
    pub name: String,
    pub value: String,
}

#[derive(Deserialize, ToSchema)]
pub struct SetLogLevelBody {
    pub level: String,
}

// ─── Layout ──────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct LayoutCreatePaneBody {
    pub kind: String,
    pub name: Option<String>,
    /// Column width for the new pane's column (defaults to 0.5).
    pub width: Option<f64>,
    pub extra: Option<String>,
    /// When set, the new column is inserted immediately to the right of this
    /// pane's column instead of at the right of the tab.
    pub after_pane_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutSplitPaneBody {
    pub kind: String,
    pub name: Option<String>,
    pub extra: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutResizePaneBody {
    pub height: f64,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutResizeColumnBody {
    pub width: f64,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutDropBody {
    pub pane_id: i32,
    pub column_id: i32,
    pub row: u32,
    pub zone: String,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutFocusBody {
    pub pane_id: i32,
}

// ─── Pane Collections ─────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct UpdatePaneCollectionsBody {
    pub collections: Vec<String>,
}

// ─── Collections ─────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateCollectionBody {
    pub name: String,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateCollectionBody {
    pub name: Option<String>,
    pub enabled: Option<bool>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionRuleBody {
    pub addon_id: String,
    pub match_key: String,
    #[serde(default)]
    pub match_value: String,
    /// Optional workspace scope; `null` = applies to all workspaces.
    #[serde(default)]
    pub workspace_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateCollectionRulesBody {
    pub rules: Vec<CollectionRuleBody>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct CollectionOverrideBody {
    pub collection_id: String,
    pub enabled: bool,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateCollectionOverridesBody {
    pub overrides: Vec<CollectionOverrideBody>,
}

// ─── Action Positions ──────────────────────────────────────────────

#[derive(Clone, Serialize, Deserialize, ToSchema)]
pub struct AddonMetaBody {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ActionPositionBody {
    pub addon_id: String,
    pub item_type: String,
    pub item_id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub location: String,
    pub sort_order: i32,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ActionGroup {
    pub addon: AddonMetaBody,
    pub actions: Vec<ActionPositionBody>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateActionPositionsBody {
    pub positions: Vec<ActionPositionBody>,
}

#[derive(Deserialize, ToSchema)]
pub struct ActionWorkspaceOverrideBody {
    pub addon_id: String,
    pub item_type: String,
    pub item_id: String,
    pub location: String,
    pub sort_order: i32,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateActionWorkspaceOverridesBody {
    pub overrides: Vec<ActionWorkspaceOverrideBody>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct EffectiveActionPositionResponse {
    pub addon_id: String,
    pub item_id: String,
    pub item_type: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub location: String,
    pub sort_order: i32,
    pub is_global: bool,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct EffectiveActionGroup {
    pub addon: AddonMetaBody,
    pub actions: Vec<EffectiveActionPositionResponse>,
}
