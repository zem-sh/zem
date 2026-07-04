use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Environment {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}
