use maal_common::pane_addon::{CommandAddon, CommandDef, CommandResult};
use std::process::Command;

pub struct StatsAddon;

impl StatsAddon {
    pub fn new() -> Self {
        Self
    }
}

impl Default for StatsAddon {
    fn default() -> Self {
        Self::new()
    }
}

fn run_cmd(cmd: &str) -> String {
    let parts: Vec<&str> = cmd.split_whitespace().collect();
    if parts.is_empty() {
        return String::new();
    }
    let output = Command::new(parts[0])
        .args(&parts[1..])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_else(|_| format!("Failed to execute: {}", cmd));
    output
}

#[async_trait::async_trait]
impl CommandAddon for StatsAddon {
    fn name(&self) -> &str {
        "stats"
    }

    fn pane_kinds(&self) -> Vec<String> {
        vec!["stats".to_string()]
    }

    fn commands(&self) -> Vec<CommandDef> {
        vec![
            CommandDef { name: "cpu".to_string(), description: "Get CPU information".to_string() },
            CommandDef { name: "memory".to_string(), description: "Get memory usage".to_string() },
            CommandDef { name: "disk".to_string(), description: "Get disk usage".to_string() },
            CommandDef { name: "network".to_string(), description: "Get network status".to_string() },
            CommandDef { name: "uptime".to_string(), description: "Get system uptime".to_string() },
            CommandDef { name: "load".to_string(), description: "Get system load".to_string() },
            CommandDef { name: "status".to_string(), description: "Get pane status".to_string() },
        ]
    }

    async fn execute_command(
        &self,
        command: &str,
        _params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> CommandResult {
        match command {
            "cpu" => {
                let output = run_cmd("sysctl -n machdep.cpu.brand_string");
                CommandResult::ok(serde_json::json!({
                    "output": output.trim(),
                    "status": "ok"
                }))
            }
            "memory" => {
                let output = run_cmd("memory_pressure");
                CommandResult::ok(serde_json::json!({
                    "output": output.trim(),
                    "status": "ok"
                }))
            }
            "disk" => {
                let output = run_cmd("df -h /");
                CommandResult::ok(serde_json::json!({
                    "output": output.trim(),
                    "status": "ok"
                }))
            }
            "network" => {
                let output = run_cmd("ifconfig en0");
                CommandResult::ok(serde_json::json!({
                    "output": output.trim(),
                    "status": "ok"
                }))
            }
            "uptime" => {
                let output = run_cmd("uptime");
                CommandResult::ok(serde_json::json!({
                    "output": output.trim(),
                    "status": "ok"
                }))
            }
            "load" => {
                let output = run_cmd("sysctl -n vm.loadavg");
                CommandResult::ok(serde_json::json!({
                    "output": output.trim(),
                    "status": "ok"
                }))
            }
            "status" => CommandResult::ok(serde_json::json!({
                "pane": pane_id.unwrap_or(0),
                "status": "idle",
                "type": "stats"
            })),
            _ => CommandResult::err(format!("unknown command: {}", command)),
        }
    }
}
