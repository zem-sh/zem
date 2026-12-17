//! Layout engines — server-side authority over how panes are arranged in a tab.
//!
//! Each tab selects an engine via `tabs.layout_type` (`tiling` today). Engines
//! operate on an in-memory [`TabLayout`] (pure, unit-testable) and return a
//! [`LayoutDiff`] that callers persist in a single transaction and broadcast
//! as a `layout_changed` event.
//!
//! The engine abstraction is deliberate: future layout systems (floating
//! windows, traditional stacking WM, …) are new engine modules that interpret
//! the same command surface against their own state.

pub mod tiling;

use serde::{Deserialize, Serialize};

use crate::types::{Column, Pane};

/// The tiling engine identifier (the default `tabs.layout_type`).
pub const LAYOUT_TYPE_TILING: &str = "tiling";

/// Whether a tab's `layout_type` has an engine implementation. Today only the
/// tiling engine exists; new engines (floating, traditional WM) register here
/// and the layout API dispatches to them via `tab.layout_type`.
pub fn is_supported(layout_type: &str) -> bool {
    matches!(layout_type, LAYOUT_TYPE_TILING)
}

// ─── Per-pane state ────────────────────────────────────────────────────────

/// A floating pane's rectangle, in fractions (0..1) of the tab's layout
/// viewport. The server has no pixels, so clients multiply by their own.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct FloatRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// Stacking order; higher is on top.
    #[serde(default)]
    pub z: i32,
}

/// Where a floating pane came from, so docking it restores its slot.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct DockSlot {
    pub column_id: i32,
    pub row_idx: u32,
    /// Where that column sat and how wide it was. A column collapses when its
    /// last pane leaves, so these let the pane recreate its column where it
    /// was instead of landing in whatever column happens to be rightmost.
    /// Absent on slots written before they were recorded.
    #[serde(default)]
    pub column_position: Option<u32>,
    #[serde(default)]
    pub column_width: Option<f64>,
}

/// The typed view of a pane's `layout_state` JSON.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PaneLayoutState {
    /// Hidden: out of the layout. A minimized pane is never in a column — it
    /// left the grid when it was minimized, and `dock` remembers the slot it
    /// left so restoring puts it back.
    #[serde(default)]
    pub minimized: bool,
    /// Present when the pane is detached from the column grid.
    #[serde(default)]
    pub float: Option<FloatRect>,
    #[serde(default)]
    pub dock: Option<DockSlot>,
}

impl PaneLayoutState {
    /// Read the state out of a pane's JSON. Anything unparseable (a
    /// hand-edited row, an older shape) degrades to the default rather than
    /// failing the whole layout mutation.
    pub fn read(value: &serde_json::Value) -> Self {
        serde_json::from_value(value.clone()).unwrap_or_default()
    }

    pub fn to_json(&self) -> serde_json::Value {
        serde_json::to_value(self).unwrap_or_else(|_| serde_json::json!({}))
    }
}

/// Direction for `move` operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MoveDirection {
    Left,
    Right,
    Up,
    Down,
}

impl MoveDirection {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "left" => Some(MoveDirection::Left),
            "right" => Some(MoveDirection::Right),
            "up" => Some(MoveDirection::Up),
            "down" => Some(MoveDirection::Down),
            _ => None,
        }
    }
}

/// Edge of a pane a dragged pane can be dropped onto.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DropZone {
    Top,
    Bottom,
    Left,
    Right,
}

impl DropZone {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "top" => Some(DropZone::Top),
            "bottom" => Some(DropZone::Bottom),
            "left" => Some(DropZone::Left),
            "right" => Some(DropZone::Right),
            _ => None,
        }
    }
}

/// Where a dragged pane is dropped: onto a specific row edge of a column.
#[derive(Debug, Clone, Copy)]
pub struct DropTarget {
    pub column_id: i32,
    pub row_idx: u32,
    pub zone: DropZone,
}

/// In-memory layout of a single tab. Columns and panes may carry negative
/// temporary ids before they are persisted (see `new_id`).
#[derive(Debug, Clone)]
pub struct TabLayout {
    pub tab_id: i32,
    /// Columns in position order.
    pub columns: Vec<Column>,
    /// Panes of the tab.
    pub panes: Vec<Pane>,
    pub(crate) next_temp_id: i32,
}

impl TabLayout {
    pub fn new(tab_id: i32) -> Self {
        Self {
            tab_id,
            columns: Vec::new(),
            panes: Vec::new(),
            next_temp_id: -1,
        }
    }

    /// Allocate a temporary negative id for a not-yet-persisted column/pane.
    pub fn new_id(&mut self) -> i32 {
        let id = self.next_temp_id;
        self.next_temp_id -= 1;
        id
    }

    pub fn column(&self, id: i32) -> Option<&Column> {
        self.columns.iter().find(|c| c.id == id)
    }

    pub fn column_mut(&mut self, id: i32) -> Option<&mut Column> {
        self.columns.iter_mut().find(|c| c.id == id)
    }

    pub fn pane(&self, id: i32) -> Option<&Pane> {
        self.panes.iter().find(|p| p.id == id)
    }

    pub fn pane_mut(&mut self, id: i32) -> Option<&mut Pane> {
        self.panes.iter_mut().find(|p| p.id == id)
    }

    /// Panes of a column, ordered by row index.
    pub fn panes_in_column(&self, column_id: i32) -> Vec<&Pane> {
        let mut panes: Vec<&Pane> = self
            .panes
            .iter()
            .filter(|p| p.column_id == Some(column_id))
            .collect();
        panes.sort_by_key(|p| p.row_idx);
        panes
    }

    pub fn column_position(&self, column_id: i32) -> Option<u32> {
        self.column(column_id).map(|c| c.position)
    }
}

/// What a layout mutation changed. Enough to persist atomically and to emit
/// change events for the affected panes.
#[derive(Debug, Default)]
pub struct LayoutDiff {
    /// New panes (id <= 0 until persisted).
    pub panes_to_insert: Vec<Pane>,
    /// Existing panes whose layout fields (column/row/height/width) changed.
    pub pane_ids_to_update: Vec<i32>,
    pub pane_ids_to_delete: Vec<i32>,
    /// New columns (id <= 0 until persisted).
    pub columns_to_insert: Vec<Column>,
    /// Existing columns whose position/width changed.
    pub column_ids_to_update: Vec<i32>,
    pub column_ids_to_delete: Vec<i32>,
}

impl LayoutDiff {
    pub fn mark_pane_updated(&mut self, id: i32) {
        if id > 0 && !self.pane_ids_to_update.contains(&id) {
            self.pane_ids_to_update.push(id);
        }
    }

    pub fn mark_column_updated(&mut self, id: i32) {
        if id > 0 && !self.column_ids_to_update.contains(&id) {
            self.column_ids_to_update.push(id);
        }
    }

    /// Fold another diff into this one — a compound operation (float, then
    /// minimize) produces several.
    pub fn merge(&mut self, other: LayoutDiff) {
        self.panes_to_insert.extend(other.panes_to_insert);
        for id in other.pane_ids_to_update {
            self.mark_pane_updated(id);
        }
        for id in other.pane_ids_to_delete {
            if !self.pane_ids_to_delete.contains(&id) {
                self.pane_ids_to_delete.push(id);
            }
        }
        self.columns_to_insert.extend(other.columns_to_insert);
        for id in other.column_ids_to_update {
            self.mark_column_updated(id);
        }
        for id in other.column_ids_to_delete {
            if !self.column_ids_to_delete.contains(&id) {
                self.column_ids_to_delete.push(id);
            }
        }
    }
}

/// Error produced by layout operations (invalid pane/column, boundary move…).
#[derive(Debug)]
pub struct LayoutError(pub String);

impl std::fmt::Display for LayoutError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for LayoutError {}

pub type LayoutResult<T> = std::result::Result<T, LayoutError>;
