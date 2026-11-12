use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TaskSchedule {
    Manual,
    Once {
        run_at: String,
    },
    Interval {
        every_seconds: u64,
        next_run_at: String,
    },
}

impl Default for TaskSchedule {
    fn default() -> Self {
        Self::Manual
    }
}

#[derive(Debug, Clone)]
pub struct ScheduledTask {
    pub project_id: i32,
    pub name: String,
    pub schedule: TaskSchedule,
    pub schedule_user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TaskMeta {
    pub name: String,
    pub script: String,
    pub description: String,
    pub depends: Vec<String>,
    pub status: String,
    pub last_exit_code: Option<i32>,
    pub last_run_at: Option<String>,
    pub last_run_by: String,
    pub allowed_runners: Vec<String>,
    pub schedule: TaskSchedule,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Task {
    pub name: String,
    pub script: String,
    pub description: String,
    pub depends: Vec<String>,
    pub status: String,
    pub last_exit_code: Option<i32>,
    pub last_output: String,
    pub last_run_at: Option<String>,
    pub last_run_by: String,
    pub allowed_runners: Vec<String>,
    pub schedule: TaskSchedule,
    #[serde(skip)]
    pub schedule_user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TaskRun {
    pub id: i32,
    pub project_id: i32,
    pub task_name: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub output: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub duration_secs: Option<f32>,
    pub run_by: String,
}
