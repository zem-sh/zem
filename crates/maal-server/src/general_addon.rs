use maal_common::pane_addon::{CommandAddon, CommandDef, CommandResult};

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
impl CommandAddon for GeneralAddon {
    fn name(&self) -> &str {
        "general"
    }

    fn pane_kinds(&self) -> Vec<String> {
        vec!["general".to_string(), "empty".to_string()]
    }

    fn commands(&self) -> Vec<CommandDef> {
        vec![
            CommandDef { name: "server_time".to_string(), description: "Get server time".to_string() },
            CommandDef { name: "status".to_string(), description: "Get pane status".to_string() },
            CommandDef { name: "info".to_string(), description: "Get pane info".to_string() },
            CommandDef { name: "clear".to_string(), description: "Clear pane".to_string() },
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
            _ => CommandResult::err(format!("unknown command: {}", command)),
        }
    }
}
