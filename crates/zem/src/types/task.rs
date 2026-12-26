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

#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskOperationKind {
    Query,
    Mutation,
}

impl TaskOperationKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Query => "query",
            Self::Mutation => "mutation",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskOperationScope {
    Server,
    Session,
}

impl TaskOperationScope {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Server => "server",
            Self::Session => "session",
        }
    }
}

fn default_task_params() -> String {
    "{}".to_string()
}

/// What executing a task actually runs. Existing tasks are shell scripts;
/// add-on tasks call a declared pane-independent add-on query or mutation
/// through the existing task runner and scheduler.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TaskExecutor {
    Script,
    AddonOperation {
        addon_id: String,
        operation: String,
        kind: TaskOperationKind,
        scope: TaskOperationScope,
        #[serde(default = "default_task_params")]
        params: String,
    },
}

impl Default for TaskExecutor {
    fn default() -> Self {
        Self::Script
    }
}

#[derive(Debug, Clone)]
pub struct ScheduledTask {
    pub session_id: i32,
    pub name: String,
    pub schedule: TaskSchedule,
    pub schedule_user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TaskMeta {
    pub name: String,
    pub script: String,
    #[serde(default)]
    pub executor: TaskExecutor,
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
    #[serde(default)]
    pub executor: TaskExecutor,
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
    pub session_id: i32,
    pub task_name: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub output: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub duration_secs: Option<f32>,
    pub run_by: String,
}
