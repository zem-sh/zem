use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// A tiling column within a tab. Columns belong to the tab's layout engine
/// (`tabs.layout_type`) and own the panes they contain via `panes.column_id`.
/// `position` orders columns within the tab; `width` is the column's share of
/// the tab width.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Column {
    pub id: i32,
    pub tab_id: i32,
    pub position: u32,
    pub width: f64,
    pub created_at: String,
    pub updated_at: String,
}

impl Column {
    pub fn new(tab_id: i32, position: u32, width: f64) -> Self {
        let now = crate::util::time::now_rfc3339();
        Self {
            id: 0,
            tab_id,
            position,
            width,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}
