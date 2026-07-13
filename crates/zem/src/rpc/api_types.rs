use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

// ─── Generic Response Wrappers ─────────────────────────────────────────────

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ApiResponse<T> {
    pub data: T,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ListResponse<T> {
    pub items: Vec<T>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ErrorResponse {
    pub error: String,
    pub code: u16,
}

// ─── Workspace ─────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateWorkspaceBody {
    pub name: String,
    pub cwd: Option<String>,
    pub icon: Option<String>,
    pub session_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateWorkspaceBody {
    pub name: Option<String>,
    pub cwd: Option<String>,
    pub icon: Option<String>,
    pub pinned: Option<bool>,
    pub active_environment_id: Option<i32>,
}

// ─── Tab ───────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateTabBody {
    pub workspace_id: i32,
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
pub struct CreatePaneBody {
    pub tab_id: i32,
    pub kind: String,
    pub name: String,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub cwd: Option<String>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub position: Option<u32>,
    pub column_idx: Option<u32>,
    pub row_idx: Option<u32>,
    pub extra: Option<String>,
    pub collection: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdatePaneBody {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub cwd: Option<String>,
    pub status: Option<String>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub position: Option<u32>,
    pub column_idx: Option<u32>,
    pub row_idx: Option<u32>,
    pub extra: Option<String>,
    pub collection: Option<String>,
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

// ─── Session ───────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateSessionBody {
    pub name: String,
}

#[derive(Deserialize, ToSchema)]
pub struct RenameSessionBody {
    pub name: String,
}

#[derive(Deserialize, ToSchema)]
pub struct SetSessionFocusBody {
    pub focused_workspace_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct AddSessionUserBody {
    pub user_id: String,
    pub role: String,
}

// ─── Environment ───────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct CreateEnvironmentBody {
    pub name: String,
}

// ─── Variable ──────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct SetVariableBody {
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
}

// ─── User ──────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct SetFocusBody {
    pub focused_workspace_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub struct AddUserBody {
    pub username: String,
}

// ─── Addon ─────────────────────────────────────────────────────────────────

#[derive(Deserialize, ToSchema)]
pub struct ExecuteAddonCommandBody {
    pub params: Option<String>,
    pub pane_id: Option<i32>,
    pub pane: Option<String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct ExecuteAddonCommandResponse {
    pub is_final: bool,
    pub result: String,
    pub error: String,
}

#[derive(Deserialize, ToSchema)]
pub struct UpdateAddonStatusBody {
    pub status_id: String,
    pub view: Vec<StatusElementBody>,
    pub options_json: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct StatusElementBody {
    pub element_type: String,
    pub value: String,
    pub color: String,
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
    pub workspace_id: i32,
    pub task_name: String,
    pub kind: String,
    pub user_id: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct WsTaskOutput {
    pub workspace_id: i32,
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
