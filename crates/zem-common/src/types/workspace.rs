use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workspace {
    pub id: i32,
    pub name: String,
    pub cwd: Option<String>,
    pub icon: Option<String>,
    pub position: u32,
    pub pinned: bool,
    pub active_environment_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
}

impl Workspace {
    pub fn new(name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            name,
            cwd: None,
            icon: None,
            position: 0,
            pinned: false,
            active_environment_id: None,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}
