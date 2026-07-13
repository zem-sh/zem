// AddonDb service - internal Unix socket service for addon processes.
// Addons communicate via JSON-over-UnixSocket protocol (see zem-addon-sdk).

use axum::Router;
use tokio::sync::broadcast;

use crate::db::Database;
use crate::types::Event;

#[allow(dead_code)]
pub struct AddonDbServiceImpl {
    pub db: std::sync::Arc<Database>,
    pub event_tx: broadcast::Sender<Event>,
}

#[allow(dead_code)]
impl AddonDbServiceImpl {
    pub fn new(db: std::sync::Arc<Database>, event_tx: broadcast::Sender<Event>) -> Self {
        Self { db, event_tx }
    }
}

#[allow(dead_code)]
pub fn router() -> Router<()> {
    Router::new()
}
