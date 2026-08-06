use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Lightweight pane representation for list endpoints (includes `extra`)
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PaneMeta {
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
    /// Computed collection membership (addon default + rule matches).
    #[serde(default)]
    pub collections: Vec<String>,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
}

impl From<Pane> for PaneMeta {
    fn from(p: Pane) -> Self {
        PaneMeta {
            id: p.id,
            tab_id: p.tab_id,
            kind: p.kind,
            name: p.name,
            icon: p.icon,
            description: p.description,
            cwd: p.cwd,
            status: p.status,
            width: p.width,
            height: p.height,
            position: p.position,
            column_idx: p.column_idx,
            row_idx: p.row_idx,
            extra: p.extra,
            collection: p.collection,
            collections: p.collections,
            pinned: p.pinned,
            created_at: p.created_at,
            updated_at: p.updated_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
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
    /// Computed collection membership (addon default + rule matches).
    #[serde(default)]
    pub collections: Vec<String>,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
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

impl std::str::FromStr for PaneStatus {
    type Err = ();

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "running" => Ok(PaneStatus::Running),
            "error" => Ok(PaneStatus::Error),
            "success" => Ok(PaneStatus::Success),
            _ => Ok(PaneStatus::Idle),
        }
    }
}

impl Pane {
    pub fn new(tab_id: i32, kind: String, name: String) -> Self {
        let now = crate::util::time::now_rfc3339();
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
            collections: Vec::new(),
            pinned: false,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}
