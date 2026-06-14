use serde::{Deserialize, Serialize};

// ─── Server ───────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Server {
    pub id: i32,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub is_local: bool,
    pub status: ServerStatus,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ServerStatus {
    Connected,
    Disconnected,
    Error,
}

impl std::fmt::Display for ServerStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ServerStatus::Connected => write!(f, "connected"),
            ServerStatus::Disconnected => write!(f, "disconnected"),
            ServerStatus::Error => write!(f, "error"),
        }
    }
}

impl Server {
    pub fn new_local() -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0, // assigned by database
            name: "local".to_string(),
            host: "127.0.0.1".to_string(),
            port: 50051,
            is_local: true,
            status: ServerStatus::Disconnected,
            created_at: now.clone(),
            updated_at: now,
        }
    }

    pub fn new_remote(name: String, host: String, port: u16) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0, // assigned by database
            name,
            host,
            port,
            is_local: false,
            status: ServerStatus::Disconnected,
            created_at: now.clone(),
            updated_at: now,
        }
    }

    pub fn endpoint(&self) -> String {
        format!("http://{}:{}", self.host, self.port)
    }
}

// ─── Workspace ────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workspace {
    pub id: i32,
    pub server_id: i32,
    pub name: String,
    pub cwd: Option<String>,
    pub icon: Option<String>,
    pub position: u32,
    pub focused_pane_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
}

impl Workspace {
    pub fn new(server_id: i32, name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            server_id,
            name,
            cwd: None,
            icon: None,
            position: 0,
            focused_pane_id: None,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}

// ─── Pane ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pane {
    pub id: i32,
    pub workspace_id: i32,
    pub kind: String,
    pub name: String,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub cwd: Option<String>,
    pub status: PaneStatus,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub position: u32,
    pub column_idx: u32,
    pub row_idx: u32,
    pub extra: serde_json::Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PaneStatus {
    Idle,
    Running,
    Error,
    Exited,
}

impl std::fmt::Display for PaneStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PaneStatus::Idle => write!(f, "idle"),
            PaneStatus::Running => write!(f, "running"),
            PaneStatus::Error => write!(f, "error"),
            PaneStatus::Exited => write!(f, "exited"),
        }
    }
}

impl Pane {
    pub fn new(workspace_id: i32, kind: String, name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            workspace_id,
            kind,
            name,
            icon: None,
            description: None,
            cwd: None,
            status: PaneStatus::Idle,
            width: None,
            height: None,
            position: 0,
            column_idx: 0,
            row_idx: 0,
            extra: serde_json::Value::Object(serde_json::Map::new()),
            created_at: now.clone(),
            updated_at: now,
        }
    }

    pub fn get_extra<T: serde::de::DeserializeOwned>(&self, key: &str) -> Option<T> {
        self.extra.get(key).and_then(|v| serde_json::from_value(v.clone()).ok())
    }

    pub fn set_extra(&mut self, key: &str, value: serde_json::Value) {
        if let serde_json::Value::Object(ref mut map) = self.extra {
            map.insert(key.to_string(), value);
        }
    }
}
