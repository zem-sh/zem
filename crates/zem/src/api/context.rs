use std::collections::VecDeque;
use std::sync::Arc;

use serde::Serialize;
use tokio::sync::{broadcast, RwLock, Semaphore};
use tracing_subscriber::reload::Handle;

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::registry::Registry;
use crate::task_runner::TaskRunner;
use crate::types::Event;

use super::helpers::build_event;

pub type ReloadHandle = Handle<tracing_subscriber::filter::EnvFilter, tracing_subscriber::Registry>;

#[derive(Clone, Serialize)]
pub struct LogRecord {
    pub level: String,
    pub target: String,
    pub message: String,
    pub timestamp: i64,
}

pub const MAX_CONCURRENT_TASKS: usize = 8;
pub const MAX_LOG_BUFFER: usize = 500;

pub type LogBuffer = Arc<RwLock<VecDeque<LogRecord>>>;

#[derive(Clone)]
pub struct AppContext {
    pub db: Arc<Database>,
    pub addon_manager: Arc<AddonManager>,
    pub registry: Arc<Registry>,
    pub task_runner: Arc<TaskRunner>,
    pub event_tx: broadcast::Sender<Event>,
    pub log_tx: broadcast::Sender<LogRecord>,
    pub log_buffer: LogBuffer,
    pub log_level_handle: ReloadHandle,
    pub task_semaphore: Arc<Semaphore>,
}

impl AppContext {
    pub fn broadcast_event(&self, event_type: &str, payload: &serde_json::Value, workspace_id: Option<i32>) {
        let _ = self.event_tx.send(build_event(event_type, payload, workspace_id));
    }
}
