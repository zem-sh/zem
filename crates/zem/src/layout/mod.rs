//! Layout engines — server-side authority over how panes are arranged in a tab.
//!
//! Each tab selects an engine via `tabs.layout_type`. The host owns pane
//! identity and host flags (`minimized`). The engine owns an opaque JSON
//! document stored on the tab. Built-in engines run in-process; addon engines
//! speak the same contract over the addon protocol.

pub mod floating;
pub mod host;
pub mod tiling;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use crate::types::Pane;

/// The tiling engine identifier (the default `tabs.layout_type`).
pub const LAYOUT_TYPE_TILING: &str = "tiling";
/// Desktop floating engine: every pane is a window.
pub const LAYOUT_TYPE_FLOATING: &str = "floating";

/// `app_settings` key holding the server-wide default layout engine for new
/// tabs. Unset means [`LAYOUT_TYPE_TILING`]. The value is any engine id the
/// host can run: a built-in engine or an add-on layout (`<addon>:<layout>`),
/// so a future layout extension needs no change here.
pub const DEFAULT_LAYOUT_SETTING_KEY: &str = "default_layout_type";

/// Maximum serialized size of an engine document, in bytes.
pub const MAX_DOCUMENT_BYTES: usize = 256 * 1024;

/// Whether `layout_type` is a built-in engine.
pub fn is_builtin(layout_type: &str) -> bool {
    matches!(layout_type, LAYOUT_TYPE_TILING | LAYOUT_TYPE_FLOATING)
}

/// Host-owned flags every engine must honor.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct HostPaneFlags {
    #[serde(default)]
    pub minimized: bool,
}

impl HostPaneFlags {
    pub fn read(value: &Value) -> Self {
        serde_json::from_value(value.clone()).unwrap_or_default()
    }

    pub fn to_json(&self) -> Value {
        serde_json::to_value(self).unwrap_or_else(|_| serde_json::json!({}))
    }

    pub fn of(pane: &Pane) -> Self {
        Self::read(&pane.layout_state)
    }
}

/// Host-readable placement so a client that does not know the engine can
/// still list panes, park minimized ones, and pick a focus successor.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Presentation {
    /// Visible panes in engine order.
    pub order: Vec<i32>,
    /// Panes the host has minimized, or the engine has otherwise hidden.
    pub hidden: Vec<i32>,
}

impl Presentation {
    pub fn successor(&self, leaving: i32) -> Option<i32> {
        if let Some(idx) = self.order.iter().position(|id| *id == leaving) {
            if let Some(next) = self
                .order
                .get(idx + 1)
                .or_else(|| idx.checked_sub(1).and_then(|i| self.order.get(i)))
            {
                return Some(*next);
            }
        }
        self.order.iter().copied().find(|id| *id != leaving)
    }
}

/// An engine command: `{ op, payload }`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineCommand {
    pub op: String,
    #[serde(default)]
    pub payload: Value,
}

/// Error produced by layout operations.
#[derive(Debug)]
pub struct LayoutError(pub String);

impl std::fmt::Display for LayoutError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for LayoutError {}

pub type LayoutResult<T> = std::result::Result<T, LayoutError>;

/// Collect every integer that looks like a pane id from a document. Used to
/// validate addon engine output: referenced ids must belong to the tab.
pub fn pane_ids_in_document(value: &Value) -> Vec<i32> {
    let mut ids = Vec::new();
    collect_ids(value, &mut ids, false);
    ids.sort_unstable();
    ids.dedup();
    ids
}

fn collect_ids(value: &Value, ids: &mut Vec<i32>, in_pane_slot: bool) {
    match value {
        Value::Number(n) => {
            if in_pane_slot {
                push_id(n.as_i64(), ids);
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_ids(item, ids, in_pane_slot);
            }
        }
        Value::Object(map) => {
            if in_pane_slot {
                if let Some(id) = map.get("id").and_then(|v| v.as_i64()) {
                    push_id(Some(id), ids);
                }
            }
            for (key, child) in map {
                if matches!(
                    key.as_str(),
                    "pane_id" | "paneId" | "focused" | "focused_pane_id" | "active_pane_id"
                ) {
                    collect_ids(child, ids, true);
                } else if key == "panes" || key == "windows" || key == "order" || key == "hidden" {
                    collect_ids(child, ids, true);
                } else if key == "detached" {
                    if let Some(detached) = child.as_object() {
                        for pane_key in detached.keys() {
                            if let Ok(id) = pane_key.parse::<i32>() {
                                push_id(Some(id as i64), ids);
                            }
                        }
                    }
                    collect_ids(child, ids, false);
                } else if key != "id" {
                    collect_ids(child, ids, false);
                }
            }
        }
        _ => {}
    }
}

fn push_id(id: Option<i64>, ids: &mut Vec<i32>) {
    if let Some(id) = id {
        if id > 0 && id <= i32::MAX as i64 {
            ids.push(id as i32);
        }
    }
}

/// Validate an engine document against the tab's pane set.
pub fn validate_document(
    document: &Value,
    pane_ids: &[i32],
    presentation: &Presentation,
) -> LayoutResult<()> {
    let encoded = serde_json::to_vec(document)
        .map_err(|e| LayoutError(format!("layout document is not serializable: {e}")))?;
    if encoded.len() > MAX_DOCUMENT_BYTES {
        return Err(LayoutError("layout document is too large".into()));
    }

    let known: std::collections::HashSet<i32> = pane_ids.iter().copied().collect();
    for id in pane_ids_in_document(document) {
        if !known.contains(&id) {
            return Err(LayoutError(format!(
                "layout document references unknown pane {id}"
            )));
        }
    }

    let mut seen = std::collections::HashSet::new();
    for id in presentation.order.iter().chain(presentation.hidden.iter()) {
        if !known.contains(id) {
            return Err(LayoutError(format!(
                "presentation references unknown pane {id}"
            )));
        }
        if !seen.insert(*id) {
            return Err(LayoutError(format!(
                "presentation lists pane {id} more than once"
            )));
        }
    }
    for id in pane_ids {
        if !seen.contains(id) {
            return Err(LayoutError(format!("presentation omitted pane {id}")));
        }
    }
    Ok(())
}

/// Rewrite pane ids inside an engine document after a clone or preset load.
pub fn remap_pane_ids(value: &Value, map: &std::collections::HashMap<i32, i32>) -> Value {
    remap_ids(value, map, false)
}

fn remap_ids(
    value: &Value,
    map: &std::collections::HashMap<i32, i32>,
    in_pane_slot: bool,
) -> Value {
    match value {
        Value::Number(n) if in_pane_slot => {
            if let Some(id) = n.as_i64() {
                if let Some(mapped) = map.get(&(id as i32)) {
                    return Value::from(*mapped);
                }
            }
            value.clone()
        }
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|item| remap_ids(item, map, in_pane_slot))
                .collect(),
        ),
        Value::Object(obj) => {
            let mut next = serde_json::Map::new();
            for (key, child) in obj {
                if let Ok(old) = key.parse::<i32>() {
                    if let Some(mapped) = map.get(&old) {
                        next.insert(mapped.to_string(), remap_ids(child, map, false));
                        continue;
                    }
                }
                if in_pane_slot && key == "id" {
                    next.insert(key.clone(), remap_ids(child, map, true));
                } else if matches!(
                    key.as_str(),
                    "pane_id" | "paneId" | "focused" | "focused_pane_id" | "active_pane_id"
                ) {
                    next.insert(key.clone(), remap_ids(child, map, true));
                } else if key == "panes" || key == "windows" || key == "order" || key == "hidden" {
                    next.insert(key.clone(), remap_ids(child, map, true));
                } else {
                    next.insert(key.clone(), remap_ids(child, map, false));
                }
            }
            Value::Object(next)
        }
        _ => value.clone(),
    }
}

/// Built-in engine dispatch. Addon engines are handled by [`host`].
pub fn builtin_init(layout_type: &str, pane_ids: &[i32]) -> LayoutResult<Value> {
    match layout_type {
        LAYOUT_TYPE_TILING => tiling::init(pane_ids),
        LAYOUT_TYPE_FLOATING => floating::init(pane_ids),
        other => Err(LayoutError(format!("unsupported layout type '{other}'"))),
    }
}

pub fn builtin_apply(
    layout_type: &str,
    document: &Value,
    flags: &[(i32, HostPaneFlags)],
    command: &EngineCommand,
) -> LayoutResult<Value> {
    match layout_type {
        LAYOUT_TYPE_TILING => tiling::apply(document, flags, command),
        LAYOUT_TYPE_FLOATING => floating::apply(document, flags, command),
        other => Err(LayoutError(format!("unsupported layout type '{other}'"))),
    }
}

pub fn builtin_place(
    layout_type: &str,
    document: &Value,
    pane_id: i32,
    hint: &Value,
) -> LayoutResult<Value> {
    match layout_type {
        LAYOUT_TYPE_TILING => tiling::place(document, pane_id, hint),
        LAYOUT_TYPE_FLOATING => floating::place(document, pane_id, hint),
        other => Err(LayoutError(format!("unsupported layout type '{other}'"))),
    }
}

pub fn builtin_remove(layout_type: &str, document: &Value, pane_id: i32) -> LayoutResult<Value> {
    match layout_type {
        LAYOUT_TYPE_TILING => tiling::remove(document, pane_id),
        LAYOUT_TYPE_FLOATING => floating::remove(document, pane_id),
        other => Err(LayoutError(format!("unsupported layout type '{other}'"))),
    }
}

pub fn builtin_present(
    layout_type: &str,
    document: &Value,
    flags: &[(i32, HostPaneFlags)],
) -> LayoutResult<Presentation> {
    match layout_type {
        LAYOUT_TYPE_TILING => tiling::present(document, flags),
        LAYOUT_TYPE_FLOATING => floating::present(document, flags),
        other => Err(LayoutError(format!("unsupported layout type '{other}'"))),
    }
}

pub fn empty_document(layout_type: &str) -> Value {
    builtin_init(layout_type, &[]).unwrap_or_else(|_| serde_json::json!({}))
}

pub use host::fallback_present;

// Re-exports used by the tiling engine's in-memory working state.
pub use tiling::{
    DockSlot, DropTarget, DropZone, FloatRect, LayoutDiff, MoveDirection, PaneLayoutState,
    TabLayout,
};

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn tiling_column_ids_are_not_pane_ids() {
        let document = json!({
            "columns": [{ "id": 1, "width": 0.5, "panes": [{ "id": 67, "height": 1.0 }] }],
            "detached": { "68": { "float": { "x": 0.1, "y": 0.1, "w": 0.4, "h": 0.4, "z": 1 } } },
            "next_column_id": 2
        });
        assert_eq!(pane_ids_in_document(&document), vec![67, 68]);
        let presentation = Presentation {
            order: vec![67],
            hidden: vec![68],
        };
        validate_document(&document, &[67, 68], &presentation).unwrap();
    }

    #[test]
    fn remap_rewrites_pane_ids_and_keeps_column_ids() {
        let document = json!({
            "columns": [{ "id": 1, "width": 0.5, "panes": [{ "id": 10, "height": 1.0 }] }],
            "detached": {}
        });
        let mut map = std::collections::HashMap::new();
        map.insert(10, 20);
        let remapped = remap_pane_ids(&document, &map);
        assert_eq!(remapped["columns"][0]["id"], 1);
        assert_eq!(remapped["columns"][0]["panes"][0]["id"], 20);
    }
}
