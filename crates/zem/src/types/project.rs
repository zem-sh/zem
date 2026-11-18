use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Project {
    pub id: i32,
    pub name: String,
    pub workspace_id: i32,
    pub cwd: Option<String>,
    /// Dynamically-set working directory (e.g. from a terminal pane). Used as
    /// a fallback when no manual `cwd` is set. Internal — never exposed to
    /// clients; the server resolves and exposes `resolved_cwd` instead.
    #[serde(skip_serializing, default)]
    pub temp_cwd: Option<String>,
    pub base_directory: Option<String>,
    /// The effective working directory, resolved server-side (manual `cwd` →
    /// `temp_cwd` → `base_directory` → workspace base). Computed for API
    /// responses; not persisted.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub resolved_cwd: Option<String>,
    pub icon: Option<String>,
    /// Optional background color for the project in the sidebar. `None` means
    /// the default surface (`bg-foreground/5` in the web client),
    /// `"transparent"` means no background at all, and any other value is a CSS
    /// color (including alpha).
    pub color: Option<String>,
    pub position: u32,
    pub pinned: bool,
    pub active_environment_id: Option<i32>,
    /// The tab this project had focused last. Focus lives on the item so
    /// switching projects restores the tab the user left it on.
    pub focused_tab_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
}

impl Project {
    pub fn new(name: String, workspace_id: i32) -> Self {
        let now = crate::util::time::now_rfc3339();
        Self {
            id: 0,
            name,
            workspace_id,
            cwd: None,
            temp_cwd: None,
            base_directory: None,
            resolved_cwd: None,
            icon: None,
            color: None,
            position: 0,
            pinned: false,
            active_environment_id: None,
            focused_tab_id: None,
            created_at: now.clone(),
            updated_at: now,
        }
    }
}
