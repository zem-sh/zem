use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Project {
    pub id: i32,
    pub name: String,
    pub workspace_id: i32,
    pub cwd: Option<String>,
    pub base_directory: Option<String>,
    pub icon: Option<String>,
    pub position: u32,
    pub pinned: bool,
    pub active_environment_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
}

impl Project {
    pub fn new(name: String, workspace_id: i32) -> Self {
        let now = crate::util::time::now_rfc3339();
        Self {
            id: 0,
            name,
            workspace_id,
            cwd: None,
            base_directory: None,
            icon: None,
            position: 0,
            pinned: false,
            active_environment_id: None,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}
