use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Task {
    pub name: String,
    pub command: String,
    pub description: String,
    pub depends: Vec<String>,
    pub status: String,
    pub last_exit_code: Option<i32>,
    pub last_output: String,
    pub last_run_at: Option<String>,
    pub last_run_by: String,
    pub allowed_runners: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TaskRun {
    pub id: i32,
    pub workspace_id: i32,
    pub task_name: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub output: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub duration_secs: Option<f32>,
    pub run_by: String,
}

impl Task {
    pub fn new(name: String, command: String) -> Self {
        Self {
            name,
            command,
            description: String::new(),
            depends: Vec::new(),
            status: "idle".to_string(),
            last_exit_code: None,
            last_output: String::new(),
            last_run_at: None,
            last_run_by: String::new(),
            allowed_runners: Vec::new(),
        }
    }
}
