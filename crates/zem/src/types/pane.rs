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
    /// The pane's owning column (`None` for engines that don't tile into
    /// columns, e.g. a future floating layout).
    #[serde(default)]
    pub column_id: Option<i32>,
    pub row_idx: u32,
    pub extra: serde_json::Value,
    /// Engine-owned layout state for this pane (minimized, floating rect…).
    /// Opaque here; `crate::layout::PaneLayoutState` is the typed view.
    #[serde(default)]
    pub layout_state: serde_json::Value,
    pub collection: Option<String>,
    /// Computed collection membership (addon default + rule matches).
    #[serde(default)]
    pub collections: Vec<String>,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
    /// Dynamically-set display name (e.g. from an addon based on pane state).
    /// Internal — never exposed to clients; the server resolves and exposes
    /// `resolved_name` instead.
    #[serde(skip_serializing, default)]
    pub temp_name: Option<String>,
    /// Dynamically-set display icon (e.g. from an addon based on pane state).
    /// Internal — never exposed to clients; the server resolves and exposes
    /// `resolved_icon` instead.
    #[serde(skip_serializing, default)]
    pub temp_icon: Option<String>,
    /// The effective display name, resolved server-side (manual `name` →
    /// `temp_name`). Computed for API responses; not persisted.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub resolved_name: Option<String>,
    /// The effective display icon, resolved server-side (manual `icon` →
    /// `temp_icon`). Computed for API responses; not persisted.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub resolved_icon: Option<String>,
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
            column_id: p.column_id,
            row_idx: p.row_idx,
            extra: p.extra,
            layout_state: p.layout_state,
            collection: p.collection,
            collections: p.collections,
            pinned: p.pinned,
            created_at: p.created_at,
            updated_at: p.updated_at,
            temp_name: p.temp_name,
            temp_icon: p.temp_icon,
            resolved_name: p.resolved_name,
            resolved_icon: p.resolved_icon,
        }
    }
}

/// The canonical pane id for a pane name declared by `addon_id`:
/// `<addon id>:<pane name>`, e.g. `sh.zem.base:terminal`. A name that is
/// already qualified is returned unchanged.
pub fn pane_id(addon_id: &str, name: &str) -> String {
    if name.contains(':') {
        name.to_string()
    } else {
        format!("{}:{}", addon_id, name)
    }
}

/// The pane-name part of a pane id (`<addon id>:<pane name>`).
pub fn pane_name(pane_id: &str) -> &str {
    pane_id
        .rsplit_once(':')
        .map(|(_, name)| name)
        .unwrap_or(pane_id)
}

/// The addon id part of a pane id (`<addon id>:<pane name>`), or `None` for a
/// bare pane name that predates pane ids.
pub fn addon_id(pane_id: &str) -> Option<&str> {
    pane_id.split_once(':').map(|(addon_id, _)| addon_id)
}

/// Resolve the effective display name for a pane: the user-set manual `name`
/// wins; otherwise the dynamically-set `temp_name` (e.g. what an addon last
/// recorded) is used.
///
/// The legacy default name `"Terminal"` was written onto all panes regardless
/// of kind. Treat it as empty for non-terminal panes so that addon-set temp
/// names (explorer connection, note title, etc.) can surface.
pub fn resolve_pane_display_name(manual: &str, temp: Option<&str>, kind: &str) -> Option<String> {
    let is_stale_terminal = manual == "Terminal" && pane_name(kind) != "terminal";
    if !manual.is_empty() && !is_stale_terminal {
        return Some(manual.to_string());
    }
    temp.filter(|t| !t.is_empty()).map(|t| t.to_string())
}

/// Resolve the effective display icon for a pane: the user-set manual `icon`
/// wins; otherwise the dynamically-set `temp_icon` is used.
pub fn resolve_pane_display_icon(manual: Option<&str>, temp: Option<&str>) -> Option<String> {
    if let Some(icon) = manual.filter(|i| !i.is_empty()) {
        return Some(icon.to_string());
    }
    temp.filter(|t| !t.is_empty()).map(|t| t.to_string())
}

/// What a pane's manual icon has to become when its dynamic icon changes.
///
/// The user-facing `icon` column doubles as the kind's *default* icon, applied
/// at creation. A dynamic icon must win over that default but never over a
/// genuinely user-chosen icon, so:
///   * setting a dynamic icon clears a manual icon that is only the default;
///   * clearing one restores the default when the manual icon is empty and a
///     dynamic icon was actually active — an addon clearing unconditionally
///     must not stamp the default onto a pane whose icon the user removed.
///
/// `Some(new)` means the manual icon has to be written; `None` leaves it alone.
pub fn manual_icon_after_temp_change(
    manual: Option<&str>,
    prior_temp: Option<&str>,
    next_temp: Option<&str>,
    default_icon: Option<&str>,
) -> Option<Option<String>> {
    let default = default_icon?;
    match next_temp {
        Some(_) => {
            if manual == Some(default) {
                Some(None)
            } else {
                None
            }
        }
        None => {
            if prior_temp.is_some() && manual.is_none() {
                Some(Some(default.to_string()))
            } else {
                None
            }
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
    /// The pane's owning column (`None` for engines that don't tile into
    /// columns, e.g. a future floating layout).
    #[serde(default)]
    pub column_id: Option<i32>,
    pub row_idx: u32,
    pub extra: serde_json::Value,
    /// Engine-owned layout state for this pane (minimized, floating rect…).
    /// Opaque here; `crate::layout::PaneLayoutState` is the typed view.
    #[serde(default)]
    pub layout_state: serde_json::Value,
    pub collection: Option<String>,
    /// Computed collection membership (addon default + rule matches).
    #[serde(default)]
    pub collections: Vec<String>,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
    /// Dynamically-set display name (e.g. from an addon based on pane state).
    /// Internal — never exposed to clients; the server resolves and exposes
    /// `resolved_name` instead.
    #[serde(skip_serializing, default)]
    pub temp_name: Option<String>,
    /// Dynamically-set display icon (e.g. from an addon based on pane state).
    /// Internal — never exposed to clients; the server resolves and exposes
    /// `resolved_icon` instead.
    #[serde(skip_serializing, default)]
    pub temp_icon: Option<String>,
    /// The effective display name, resolved server-side (manual `name` →
    /// `temp_name`). Computed for API responses; not persisted.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub resolved_name: Option<String>,
    /// The effective display icon, resolved server-side (manual `icon` →
    /// `temp_icon`). Computed for API responses; not persisted.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub resolved_icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum PaneStatus {
    Idle,
    Running,
    /// A coding agent is actively working (the terminal addon drives this, so
    /// an agent is distinguishable from a generic command's `Running`).
    Working,
    /// A coding agent is waiting for the user (permission prompt, etc.).
    Blocked,
    /// Work finished while this pane was not focused and still needs review.
    Done,
    Error,
    Success,
}

impl std::fmt::Display for PaneStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PaneStatus::Idle => write!(f, "idle"),
            PaneStatus::Running => write!(f, "running"),
            PaneStatus::Working => write!(f, "working"),
            PaneStatus::Blocked => write!(f, "blocked"),
            PaneStatus::Done => write!(f, "done"),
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
            "working" => Ok(PaneStatus::Working),
            "blocked" => Ok(PaneStatus::Blocked),
            "done" => Ok(PaneStatus::Done),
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
            column_id: None,
            row_idx: 0,
            extra: serde_json::Value::Object(serde_json::Map::new()),
            layout_state: serde_json::Value::Object(serde_json::Map::new()),
            collection: None,
            collections: Vec::new(),
            pinned: false,
            created_at: now.clone(),
            updated_at: now,
            temp_name: None,
            temp_icon: None,
            resolved_name: None,
            resolved_icon: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pane_id_qualifies_bare_names_only() {
        assert_eq!(pane_id("sh.zem.base", "terminal"), "sh.zem.base:terminal");
        assert_eq!(
            pane_id("sh.zem.base", "sh.zem.base:terminal"),
            "sh.zem.base:terminal"
        );
        assert_eq!(pane_name("sh.zem.base:terminal"), "terminal");
    }

    #[test]
    fn manual_name_wins_over_temp_name() {
        assert_eq!(
            resolve_pane_display_name("Manual", Some("temp"), "explorer").as_deref(),
            Some("Manual")
        );
    }

    #[test]
    fn empty_manual_name_falls_back_to_temp_name() {
        assert_eq!(
            resolve_pane_display_name("", Some("temp"), "explorer").as_deref(),
            Some("temp")
        );
    }

    #[test]
    fn empty_temp_name_is_ignored() {
        assert_eq!(resolve_pane_display_name("", Some(""), "terminal"), None);
        assert_eq!(resolve_pane_display_name("", None, "terminal"), None);
    }

    #[test]
    fn stale_terminal_name_yields_to_temp_for_non_terminal() {
        // Explorer pane with legacy "Terminal" name → temp_name surfaces
        assert_eq!(
            resolve_pane_display_name("Terminal", Some("s3://my-bucket"), "explorer").as_deref(),
            Some("s3://my-bucket")
        );
    }

    #[test]
    fn terminal_pane_keeps_terminal_name() {
        // Real terminal panes keep "Terminal" as their display name
        assert_eq!(
            resolve_pane_display_name("Terminal", None, "terminal").as_deref(),
            Some("Terminal")
        );
    }

    #[test]
    fn stale_terminal_without_temp_returns_none() {
        // Explorer with legacy "Terminal" and no temp → None (client falls back to registry)
        assert_eq!(
            resolve_pane_display_name("Terminal", None, "explorer"),
            None
        );
    }

    #[test]
    fn manual_icon_wins_over_temp_icon() {
        assert_eq!(
            resolve_pane_display_icon(Some("nerd:terminal"), Some("nerd:server")).as_deref(),
            Some("nerd:terminal")
        );
    }

    #[test]
    fn missing_manual_icon_uses_temp_icon() {
        assert_eq!(
            resolve_pane_display_icon(None, Some("nerd:server")).as_deref(),
            Some("nerd:server")
        );
    }

    #[test]
    fn empty_icons_fall_through() {
        assert_eq!(resolve_pane_display_icon(Some(""), Some("")), None);
        assert_eq!(resolve_pane_display_icon(None, None), None);
    }

    #[test]
    fn setting_a_temp_icon_drops_a_manual_icon_that_is_only_the_default() {
        assert_eq!(
            manual_icon_after_temp_change(
                Some("nerd:terminal"),
                None,
                Some("agent:claude"),
                Some("nerd:terminal")
            ),
            Some(None)
        );
    }

    #[test]
    fn setting_a_temp_icon_leaves_a_user_chosen_icon_alone() {
        assert_eq!(
            manual_icon_after_temp_change(
                Some("emoji:🚀"),
                None,
                Some("agent:claude"),
                Some("nerd:terminal")
            ),
            None
        );
    }

    #[test]
    fn clearing_a_temp_icon_restores_the_default_when_nothing_manual_is_set() {
        assert_eq!(
            manual_icon_after_temp_change(None, Some("agent:claude"), None, Some("nerd:terminal")),
            Some(Some("nerd:terminal".to_string()))
        );
    }

    #[test]
    fn clearing_without_a_temp_icon_changes_nothing() {
        assert_eq!(
            manual_icon_after_temp_change(None, None, None, Some("nerd:terminal")),
            None
        );
    }

    #[test]
    fn a_kind_without_a_default_icon_changes_nothing() {
        assert_eq!(
            manual_icon_after_temp_change(Some("nerd:terminal"), None, Some("agent:claude"), None),
            None
        );
    }
}
