use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// How a column shows the panes stacked in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, Default)]
#[serde(rename_all = "snake_case")]
pub enum ColumnDisplay {
    /// Every pane is visible, sharing the column's height.
    #[default]
    Normal,
    /// One pane fills the column; the rest are tabs.
    Tabbed,
}

impl ColumnDisplay {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "normal" | "stacked" => Some(Self::Normal),
            "tabbed" | "tabs" => Some(Self::Tabbed),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Normal => "normal",
            Self::Tabbed => "tabbed",
        }
    }
}

/// Viewport edge a column can pin to while the rest of the strip scrolls.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PinEdge {
    Left,
    Right,
}

impl PinEdge {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Right => "right",
        }
    }
}

/// A tiling column within a tab. Columns belong to the tab's layout engine
/// (`tabs.layout_type`) and own the panes they contain via `panes.column_id`.
/// `position` orders columns within the tab; `width` is the column's share of
/// the tab width.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Column {
    pub id: i32,
    pub tab_id: i32,
    pub position: u32,
    pub width: f64,
    pub created_at: String,
    pub updated_at: String,
    /// Stacked panes, or one pane at a time as tabs.
    #[serde(default)]
    pub display: ColumnDisplay,
    /// Pin this column to a viewport edge. At most one column per edge.
    #[serde(default)]
    pub pin: Option<PinEdge>,
    /// Column is stretched to the full tab width; `restore_width` is the
    /// width to give back when maximize is toggled off.
    #[serde(default)]
    pub maximized: bool,
    #[serde(default)]
    pub restore_width: Option<f64>,
    /// Visible pane while the column is tabbed.
    #[serde(default)]
    pub active_pane_id: Option<i32>,
}

impl Column {
    pub fn new(tab_id: i32, position: u32, width: f64) -> Self {
        let now = crate::util::time::now_rfc3339();
        Self {
            id: 0,
            tab_id,
            position,
            width,
            created_at: now.clone(),
            updated_at: now,
            display: ColumnDisplay::Normal,
            pin: None,
            maximized: false,
            restore_width: None,
            active_pane_id: None,
        }
    }

    /// In-memory column used by the tiling engine before persistence stamps
    /// timestamps.
    pub fn tiled(id: i32, tab_id: i32, position: u32, width: f64) -> Self {
        Self {
            id,
            tab_id,
            position,
            width,
            created_at: String::new(),
            updated_at: String::new(),
            display: ColumnDisplay::Normal,
            pin: None,
            maximized: false,
            restore_width: None,
            active_pane_id: None,
        }
    }
}
