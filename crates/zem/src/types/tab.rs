use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Tab {
    pub id: i32,
    pub session_id: i32,
    pub name: String,
    pub icon: Option<String>,
    /// Optional working directory for this tab. When set, panes in the tab
    /// resolve their cwd from here instead of the session's cwd (e.g. a tab
    /// opened for a git worktree).
    #[serde(default)]
    pub cwd: Option<String>,
    pub position: u32,
    pub pinned: bool,
    /// The layout engine that arranges this tab's panes (e.g. `tiling`).
    pub layout_type: String,
    /// Engine-owned layout document. Opaque to the host.
    #[serde(default)]
    pub layout_document: serde_json::Value,
    /// Bumped by every write to this tab's layout. A snapshot carrying a lower
    /// revision than the client already applied is stale and must be dropped.
    pub layout_revision: i64,
    /// The pane this tab had focused last. Focus lives on the item so
    /// switching tabs restores the pane the user left it on.
    pub focused_pane_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
}
