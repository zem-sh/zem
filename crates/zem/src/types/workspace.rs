use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Workspace {
    pub id: i32,
    pub name: String,
    pub owner_user_id: String,
    pub focused_project_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
    pub locked: bool,
    pub base_directory: Option<String>,
    pub created_at: String,
    pub last_active_at: String,
}



#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WorkspaceUser {
    pub workspace_id: i32,
    pub user_id: String,
    pub username: String,
    pub role: WorkspaceRole,
    pub joined_at: String,
    #[serde(default)]
    pub online: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub enum WorkspaceRole {
    Owner,
    Editor,
    Viewer,
}

impl WorkspaceRole {
    pub fn as_str(&self) -> &str {
        match self {
            WorkspaceRole::Owner => "owner",
            WorkspaceRole::Editor => "editor",
            WorkspaceRole::Viewer => "viewer",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "owner" => Some(WorkspaceRole::Owner),
            "editor" => Some(WorkspaceRole::Editor),
            "viewer" => Some(WorkspaceRole::Viewer),
            _ => None,
        }
    }
}
