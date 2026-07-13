use std::sync::Arc;

use tokio::sync::broadcast;

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::types::Event;

use super::helpers::build_event;

#[derive(Clone)]
pub struct AppContext {
    pub db: Arc<Database>,
    pub addon_manager: Arc<AddonManager>,
    pub event_tx: broadcast::Sender<Event>,
}

impl AppContext {
    pub fn broadcast_event(&self, event_type: &str, payload: &serde_json::Value) {
        let _ = self.event_tx.send(build_event(event_type, payload));
    }
}
