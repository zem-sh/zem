use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

// ─── Validation Constants ───────────────────────────────────────────────

pub const MAX_NAME_LEN: usize = 256;
pub const MAX_SCRIPT_LEN: usize = 8192;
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

pub fn validate_script(script: &str) -> Result<(), String> {
    if script.trim().is_empty() {
        return Err("script must not be empty".into());
    }
    if script.len() > MAX_SCRIPT_LEN {
        return Err(format!(
            "script exceeds maximum length of {}",
            MAX_SCRIPT_LEN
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

// ─── Session ─────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateSessionBody {
    pub name: String,
    pub cwd: Option<String>,
    pub base_directory: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateSessionBody {
    pub name: Option<String>,
    pub cwd: Option<String>,
    pub base_directory: Option<String>,
    pub icon: Option<String>,
    /// Empty string clears the color back to the default background.
    pub color: Option<String>,
    pub pinned: Option<bool>,
    pub active_environment_id: Option<i32>,
    /// Layout engine new tabs in this session start on. Empty string clears
    /// the override back to the server default.
    pub default_layout_type: Option<String>,
}

// ─── Tab ───────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateTabBody {
    pub session_id: i32,
    pub name: String,
    pub icon: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateTabBody {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub position: Option<u32>,
    pub pinned: Option<bool>,
    /// Switch this tab to another layout engine. The host re-inits the engine
    /// from the tab's current pane list.
    pub layout_type: Option<String>,
}

// ─── Pane ──────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct UpdatePaneBody {
    pub name: Option<String>,
    pub icon: Option<String>,
    /// The pane's dynamic icon, the one an addon or the pane itself drives. An
    /// empty string clears it, so the pane falls back to its own icon again.
    /// `icon` stays the user's manual choice and keeps winning over this.
    pub temp_icon: Option<String>,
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
    pub session_id: i32,
    pub name: String,
    pub script: String,
    #[serde(default)]
    pub executor: Option<crate::TaskExecutor>,
    pub description: Option<String>,
    pub depends: Option<Vec<String>>,
    pub allowed_runners: Option<Vec<String>>,
    #[serde(default)]
    pub schedule: crate::TaskSchedule,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateTaskBody {
    pub script: Option<String>,
    pub executor: Option<crate::TaskExecutor>,
    pub description: Option<String>,
    pub depends: Option<Vec<String>>,
    pub allowed_runners: Option<Vec<String>>,
    pub schedule: Option<crate::TaskSchedule>,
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
    pub session_id: i32,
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
pub struct AddUserBody {
    pub username: String,
    pub role: Option<String>,
}

// ─── Addon ─────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct InstallAddonBody {
    pub source: String,
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "scope", rename_all = "snake_case")]
pub enum AddonOperationTarget {
    Server,
    Session { session_id: i32 },
    Pane { pane: String, pane_id: Option<i32> },
}

impl<'de> Deserialize<'de> for AddonOperationTarget {
    fn deserialize<D>(deserializer: D) -> std::result::Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        use serde::de::Error;
        let value = serde_json::Value::deserialize(deserializer)?;
        let object = value
            .as_object()
            .ok_or_else(|| D::Error::custom("operation target must be an object"))?;
        let scope = object
            .get("scope")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| D::Error::custom("operation target requires a string scope"))?;
        let reject_unknown = |allowed: &[&str]| -> std::result::Result<(), D::Error> {
            if let Some(field) = object
                .keys()
                .find(|key| !allowed.iter().any(|allowed| allowed == key))
            {
                return Err(D::Error::custom(format!("unknown target field '{field}'")));
            }
            Ok(())
        };
        match scope {
            "server" => {
                reject_unknown(&["scope"])?;
                Ok(AddonOperationTarget::Server)
            }
            "session" => {
                reject_unknown(&["scope", "session_id"])?;
                let session_id = object
                    .get("session_id")
                    .and_then(serde_json::Value::as_i64)
                    .and_then(|id| i32::try_from(id).ok())
                    .ok_or_else(|| {
                        D::Error::custom("session target requires integer session_id")
                    })?;
                Ok(AddonOperationTarget::Session { session_id })
            }
            "pane" => {
                reject_unknown(&["scope", "pane", "pane_id"])?;
                let pane = object
                    .get("pane")
                    .and_then(serde_json::Value::as_str)
                    .ok_or_else(|| D::Error::custom("pane target requires string pane"))?
                    .to_string();
                let pane_id = match object.get("pane_id") {
                    None => None,
                    Some(value) => Some(
                        value
                            .as_i64()
                            .and_then(|id| i32::try_from(id).ok())
                            .ok_or_else(|| {
                                D::Error::custom("pane target pane_id must be an integer")
                            })?,
                    ),
                };
                Ok(AddonOperationTarget::Pane { pane, pane_id })
            }
            other => Err(D::Error::custom(format!("unknown target scope '{other}'"))),
        }
    }
}

#[derive(Deserialize, ToSchema)]
pub struct ExecuteAddonOperationBody {
    pub params: Option<String>,
    pub target: AddonOperationTarget,
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "scope", rename_all = "snake_case")]
pub enum AddonStatusTarget {
    Server,
    Session { session_id: i32 },
    Pane { pane_id: i32 },
}

impl<'de> Deserialize<'de> for AddonStatusTarget {
    fn deserialize<D>(deserializer: D) -> std::result::Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        use serde::de::Error;
        let value = serde_json::Value::deserialize(deserializer)?;
        let object = value
            .as_object()
            .ok_or_else(|| D::Error::custom("status target must be an object"))?;
        let scope = object
            .get("scope")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| D::Error::custom("status target requires a string scope"))?;
        let reject_unknown = |allowed: &[&str]| -> std::result::Result<(), D::Error> {
            if let Some(field) = object
                .keys()
                .find(|key| !allowed.iter().any(|allowed| allowed == key))
            {
                return Err(D::Error::custom(format!("unknown target field '{field}'")));
            }
            Ok(())
        };
        match scope {
            "server" => {
                reject_unknown(&["scope"])?;
                Ok(AddonStatusTarget::Server)
            }
            "session" => {
                reject_unknown(&["scope", "session_id"])?;
                let session_id = object
                    .get("session_id")
                    .and_then(serde_json::Value::as_i64)
                    .and_then(|id| i32::try_from(id).ok())
                    .ok_or_else(|| {
                        D::Error::custom("session target requires integer session_id")
                    })?;
                Ok(AddonStatusTarget::Session { session_id })
            }
            "pane" => {
                reject_unknown(&["scope", "pane_id"])?;
                let pane_id = object
                    .get("pane_id")
                    .and_then(serde_json::Value::as_i64)
                    .and_then(|id| i32::try_from(id).ok())
                    .ok_or_else(|| D::Error::custom("pane target requires integer pane_id"))?;
                Ok(AddonStatusTarget::Pane { pane_id })
            }
            other => Err(D::Error::custom(format!("unknown target scope '{other}'"))),
        }
    }
}

#[derive(Deserialize, ToSchema)]
pub struct ExecuteAddonStatusBody {
    pub params: Option<String>,
    pub target: AddonStatusTarget,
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
pub struct UpdateStatusBody {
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
    pub session_id: i32,
    pub task_name: String,
    pub kind: String,
    pub user_id: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsTaskOutput {
    pub session_id: i32,
    pub task_name: String,
    pub kind: String,
    pub data: Vec<u8>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsEvent {
    pub event_type: String,
    pub payload: String,
    pub timestamp: i64,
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

#[derive(Deserialize, ToSchema)]
pub struct SetDefaultLayoutBody {
    /// Layout engine id for new tabs: a built-in engine (`tiling`, `floating`)
    /// or an add-on layout (`<addon id>:<layout name>`). Validated against the
    /// engines the server can currently run.
    pub layout_type: String,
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
    /// When set, the tiling engine splits this pane's column and places the
    /// new pane below it. Other engines ignore the hint and place normally.
    pub split_from: Option<i32>,
    /// Opaque placement hint forwarded to the tab's engine.
    pub hint: Option<serde_json::Value>,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutCommandBody {
    pub op: String,
    pub payload: Option<serde_json::Value>,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutMinimizedBody {
    pub minimized: bool,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutFocusBody {
    pub pane_id: i32,
    /// Client-generated id echoed on the focus broadcast so the originating
    /// client can distinguish its own delayed echoes from remote focus.
    pub client_id: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutClosePanesBody {
    pub pane_ids: Vec<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct LayoutMinimizedPanesBody {
    pub pane_ids: Vec<i32>,
    pub minimized: bool,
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

// ─── Status Positions ──────────────────────────────────────────────

#[derive(Clone, Serialize, Deserialize, ToSchema)]
pub struct AddonMetaBody {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct StatusPositionBody {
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
pub struct StatusGroup {
    pub addon: AddonMetaBody,
    pub statuses: Vec<StatusPositionBody>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateStatusPositionsBody {
    pub positions: Vec<StatusPositionBody>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct EffectiveStatusPositionResponse {
    pub addon_id: String,
    pub item_id: String,
    pub item_type: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub location: String,
    pub sort_order: i32,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct EffectiveStatusGroup {
    pub addon: AddonMetaBody,
    pub statuses: Vec<EffectiveStatusPositionResponse>,
}
