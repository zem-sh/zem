use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Event {
    pub event_type: String,
    pub payload: String,
    pub timestamp: i64,
    pub workspace_id: Option<i32>,
}
