pub mod ffi;

use std::collections::HashMap;

use maal_common::pane_addon::{CommandDef, CommandResult, PaneAddon, PaneHandle};

pub struct GeneralAddon;

impl GeneralAddon {
    pub fn new() -> Self {
        Self
    }
}

impl Default for GeneralAddon {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait::async_trait]
impl PaneAddon for GeneralAddon {
    fn name(&self) -> &str {
        "general"
    }

    fn kind(&self) -> &str {
        "pane"
    }

    fn pane_kinds(&self) -> Vec<String> {
        vec!["general".to_string(), "empty".to_string()]
    }

    fn commands(&self) -> Vec<CommandDef> {
        vec![
            CommandDef {
                name: "server_time".to_string(),
                description: "Get server time".to_string(),
            },
            CommandDef {
                name: "status".to_string(),
                description: "Get pane status".to_string(),
            },
            CommandDef {
                name: "info".to_string(),
                description: "Get pane info".to_string(),
            },
            CommandDef {
                name: "clear".to_string(),
                description: "Clear pane".to_string(),
            },
            CommandDef {
                name: "get-initial-data".to_string(),
                description: "Get initial data on attach".to_string(),
            },
        ]
    }

    async fn execute_command(
        &self,
        command: &str,
        _params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> CommandResult {
        match command {
            "server_time" => CommandResult::ok(serde_json::json!({"server_time": true})),
            "status" => CommandResult::ok(serde_json::json!({
                "pane": pane_id.unwrap_or(0),
                "status": "idle",
                "type": "empty"
            })),
            "info" => CommandResult::ok(serde_json::json!({
                "pane": pane_id.unwrap_or(0),
                "kind": "empty",
                "status": "idle"
            })),
            "clear" => CommandResult::ok(serde_json::json!({"cleared": true})),
            "get-initial-data" => CommandResult::ok(serde_json::Value::Null),
            _ => CommandResult::err(format!("unknown command: {}", command)),
        }
    }

    async fn spawn_pane(
        &self,
        pane_id: i32,
        _cwd: Option<&str>,
        _cols: u16,
        _rows: u16,
        _env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String> {
        let (tx, _rx) = tokio::sync::broadcast::channel(1);
        Ok(PaneHandle { output_rx: None,
            pane_id,
            output_tx: tx,
        })
    }

    async fn attach_pane(&self, _session_id: i32, pane_id: i32) -> Result<PaneHandle, String> {
        let (tx, _rx) = tokio::sync::broadcast::channel(1);
        Ok(PaneHandle { output_rx: None,
            pane_id,
            output_tx: tx,
        })
    }

    async fn kill_pane(&self, _session_id: i32, _pane_id: i32) {}

    async fn resize_pane(
        &self,
        _session_id: i32,
        _pane_id: i32,
        _cols: u16,
        _rows: u16,
        _width_px: u16,
        _height_px: u16,
    ) -> Result<(), String> {
        Ok(())
    }

    async fn write_input(&self, _pane_id: i32, _data: &[u8]) -> Result<(), String> {
        Ok(())
    }

    async fn has_pane(&self, _session_id: i32, _pane_id: i32) -> bool {
        false
    }

    async fn detach_pane(&self, _session_id: i32, _pane_id: i32) {}
}
