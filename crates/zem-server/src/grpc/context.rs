use std::sync::Arc;

use tokio::sync::{broadcast, Mutex};
use zem_common::proto::Event;

use crate::addon_manager::AddonManager;
use crate::db::Database;

use super::helpers::build_event;

pub trait ServiceContext: Send + Sync {
    fn db(&self) -> &Arc<Mutex<Database>>;
    fn addon_manager(&self) -> &Arc<AddonManager>;
    fn event_tx(&self) -> &broadcast::Sender<Event>;

    fn broadcast_event(&self, event_type: &str, payload: &serde_json::Value) {
        let _ = self.event_tx().send(build_event(event_type, payload));
    }
}
