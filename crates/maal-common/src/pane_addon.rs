use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

// ── Output event from a pane ─────────────────────────────────────────────

#[derive(Debug, Clone)]
pub enum PaneOutputEvent {
    Data(Vec<u8>),
    Exit { code: i32 },
}

// ── Handle returned by spawn_pane ────────────────────────────────────────

pub struct PaneHandle {
    pub pane_id: i32,
    pub output_tx: broadcast::Sender<PaneOutputEvent>,
}

// ── Database trait for addons ────────────────────────────────────────────
// Addons use this to persist state without depending on the DB crate.

#[async_trait::async_trait]
pub trait PaneDb: Send + Sync {
    async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> anyhow::Result<()>;
    async fn set_pane_status(&self, pane_id: i32, status: &str) -> anyhow::Result<()>;
    async fn set_pane_extra_field(&self, pane_id: i32, key: &str, value: &str) -> anyhow::Result<()>;
    async fn append_pane_data(&self, pane_id: i32, kind: &str, data: &[u8]) -> anyhow::Result<()>;
    async fn load_pane_data(&self, pane_id: i32, kind: &str) -> anyhow::Result<Option<Vec<u8>>>;
    async fn clear_pane_data(&self, pane_id: i32, kind: &str) -> anyhow::Result<()>;
    async fn get_pane_cwd(&self, pane_id: i32) -> anyhow::Result<Option<String>>;
}

// ── PaneAddon trait ──────────────────────────────────────────────────────
// Each pane kind (terminal, http, stats, etc.) implements this trait.
// The PaneGateway routes operations to the correct addon.

#[async_trait::async_trait]
pub trait PaneAddon: Send + Sync {
    /// Human-readable addon name.
    fn name(&self) -> &str;

    /// Which pane kinds this addon handles (e.g. ["terminal"]).
    fn pane_kinds(&self) -> Vec<String>;

    /// Spawn a new pane. Returns a handle with an output broadcast sender.
    async fn spawn_pane(
        &self,
        pane_id: i32,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String>;

    /// Attach to an existing pane (reattach after disconnect).
    async fn attach_pane(
        &self,
        session_id: i32,
        pane_id: i32,
    ) -> Result<PaneHandle, String>;

    /// Kill a running pane.
    async fn kill_pane(&self, session_id: i32, pane_id: i32);

    /// Resize a pane.
    async fn resize_pane(
        &self,
        session_id: i32,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), String>;

    /// Write raw input to a pane (keyboard input, etc.).
    async fn write_input(&self, pane_id: i32, data: &[u8]) -> Result<(), String>;

    /// Get the current in-memory scrollback for a pane.
    fn get_scrollback(&self, pane_id: i32) -> Vec<u8>;

    /// Check if a pane exists in this addon.
    async fn has_pane(&self, session_id: i32, pane_id: i32) -> bool;

    /// Detach a client from a pane (keeps pane alive).
    async fn detach_pane(&self, session_id: i32, pane_id: i32);
}

// ── CommandAddon trait ───────────────────────────────────────────────────
// For command-based addons (general, stats, etc.) that don't manage streams.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandDef {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandResult {
    pub success: bool,
    pub data: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl CommandResult {
    pub fn ok(data: serde_json::Value) -> Self {
        Self { success: true, data, error: None }
    }
    pub fn err(msg: impl Into<String>) -> Self {
        Self { success: false, data: serde_json::Value::Null, error: Some(msg.into()) }
    }
}

#[async_trait::async_trait]
pub trait CommandAddon: Send + Sync {
    /// Addon name.
    fn name(&self) -> &str;

    /// Which pane kinds this addon handles.
    fn pane_kinds(&self) -> Vec<String>;

    /// List available commands.
    fn commands(&self) -> Vec<CommandDef>;

    /// Execute a command.
    async fn execute_command(
        &self,
        command: &str,
        params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> CommandResult;
}
