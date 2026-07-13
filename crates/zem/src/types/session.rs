use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Session {
    pub id: i32,
    pub name: String,
    pub owner_user_id: String,
    pub focused_workspace_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
    pub locked: bool,
    pub created_at: String,
    pub last_active_at: String,
}

impl Session {
    pub fn new(name: String, owner_user_id: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            name,
            owner_user_id,
            focused_workspace_id: None,
            focused_tab_id: None,
            focused_pane_id: None,
            locked: false,
            created_at: now.clone(),
            last_active_at: now,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SessionUser {
    pub session_id: i32,
    pub user_id: String,
    pub role: SessionRole,
    pub joined_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub enum SessionRole {
    Owner,
    Editor,
    Viewer,
}

impl SessionRole {
    pub fn as_str(&self) -> &str {
        match self {
            SessionRole::Owner => "owner",
            SessionRole::Editor => "editor",
            SessionRole::Viewer => "viewer",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "owner" => Some(SessionRole::Owner),
            "editor" => Some(SessionRole::Editor),
            "viewer" => Some(SessionRole::Viewer),
            _ => None,
        }
    }
}
