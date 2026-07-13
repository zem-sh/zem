use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Tab {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub icon: Option<String>,
    pub position: u32,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
}

impl Tab {
    pub fn new(workspace_id: i32, name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            workspace_id,
            name,
            icon: None,
            position: 0,
            pinned: false,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}
