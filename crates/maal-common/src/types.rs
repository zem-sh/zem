use serde::{Deserialize, Serialize};

// ─── Workspace ────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workspace {
    pub id: i32,
    pub name: String,
    pub cwd: Option<String>,
    pub icon: Option<String>,
    pub position: u32,
    pub pinned: bool,
    pub active_environment_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
}

impl Workspace {
    pub fn new(name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            name,
            cwd: None,
            icon: None,
            position: 0,
            pinned: false,
            active_environment_id: None,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}

// ─── Environment ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Environment {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}

// ─── Env ──────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Env {
    pub key: String,
    pub value: String,
    pub environment: String,
    pub created_at: String,
    pub updated_at: String,
}

// ─── Task ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub name: String,
    pub command: String,
    pub description: String,
    pub depends: Vec<String>,
}

// ─── Tab ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tab {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub icon: Option<String>,
    pub position: u32,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
}

// ─── Pane ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pane {
    pub id: i32,
    pub tab_id: i32,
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
    pub collection: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PaneStatus {
    Idle,
    Running,
    Error,
    Success,
}

impl std::fmt::Display for PaneStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PaneStatus::Idle => write!(f, "idle"),
            PaneStatus::Running => write!(f, "running"),
            PaneStatus::Error => write!(f, "error"),
            PaneStatus::Success => write!(f, "success"),
        }
    }
}

impl Pane {
    pub fn new(tab_id: i32, kind: String, name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: 0,
            tab_id,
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
            collection: None,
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
