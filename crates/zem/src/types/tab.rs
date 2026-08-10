use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Tab {
    pub id: i32,
    pub project_id: i32,
    pub name: String,
    pub icon: Option<String>,
    pub position: u32,
    pub pinned: bool,
    /// The layout engine that arranges this tab's panes (e.g. `tiling`).
    pub layout_type: String,
    pub created_at: String,
    pub updated_at: String,
}
