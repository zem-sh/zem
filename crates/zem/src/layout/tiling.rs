//! Tiling engine: panes arranged in vertical columns of stacked rows.
//!
//! This is a faithful port of the layout logic that previously lived in the
//! web client's layout store (moves, splits, drag-and-drop with zones, resize
//! clamping), so behavior is preserved while becoming server-authoritative and
//! atomic. Panes are placed in `columns`; a pane's `column_id` links it to its
//! column and `column.position` orders the columns.

use crate::types::{Column, Pane};

use super::{
    DropTarget, DropZone, LayoutDiff, LayoutError, LayoutResult, MoveDirection, TabLayout,
};

pub const MIN_PANE_HEIGHT: f64 = 0.1;
pub const MIN_COLUMN_WIDTH: f64 = 0.05;
pub const MAX_COLUMN_WIDTH: f64 = 1.0;
pub const DEFAULT_COLUMN_WIDTH: f64 = 0.5;

fn missing_pane() -> LayoutError {
    LayoutError("pane not found".into())
}

fn missing_column() -> LayoutError {
    LayoutError("column not found".into())
}

fn pane_not_in_column() -> LayoutError {
    LayoutError("pane is not in a column".into())
}

/// Create a new pane in a fresh column. When `after_pane_id` is given, the
/// column is inserted immediately to the right of that pane's column (later
/// columns shift one step right); otherwise it is appended to the right of the
/// tab. Returns the temporary id of the new pane.
pub fn new_pane(
    layout: &mut TabLayout,
    kind: &str,
    name: &str,
    width: Option<f64>,
    extra: serde_json::Value,
    after_pane_id: Option<i32>,
) -> LayoutResult<(LayoutDiff, i32)> {
    let width = width
        .unwrap_or(DEFAULT_COLUMN_WIDTH)
        .clamp(MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH);

    let mut diff = LayoutDiff::default();
    let position = match after_pane_id {
        Some(pid) => {
            let src = layout.pane(pid).cloned().ok_or_else(missing_pane)?;
            let src_col_id = src.column_id.ok_or_else(pane_not_in_column)?;
            let src_pos = layout
                .column(src_col_id)
                .map(|c| c.position)
                .ok_or_else(missing_column)?;
            // Shift every column at/after the insertion point one step right so
            // the new column lands immediately beside the source column.
            for col in layout.columns.iter_mut() {
                if col.position >= src_pos + 1 {
                    col.position += 1;
                    diff.mark_column_updated(col.id);
                }
            }
            src_pos + 1
        }
        None => layout
            .columns
            .iter()
            .map(|c| c.position)
            .max()
            .map_or(0, |p| p + 1),
    };

    let col_id = layout.new_id();
    let col = Column {
        id: col_id,
        tab_id: layout.tab_id,
        position,
        width,
        created_at: String::new(),
        updated_at: String::new(),
    };
    layout.columns.push(col.clone());

    let pane_id = layout.new_id();
    let mut pane = Pane::new(layout.tab_id, kind.to_string(), name.to_string());
    pane.id = pane_id;
    pane.column_id = Some(col_id);
    pane.row_idx = 0;
    pane.width = Some(width);
    pane.height = Some(1.0);
    pane.extra = extra;
    layout.panes.push(pane.clone());

    diff.columns_to_insert.push(col);
    diff.panes_to_insert.push(pane);
    Ok((diff, pane_id))
}

/// Split the given pane's column: append a new pane below its panes.
/// Returns the temporary id of the new pane.
pub fn split(
    layout: &mut TabLayout,
    pane_id: i32,
    kind: &str,
    name: &str,
    extra: serde_json::Value,
) -> LayoutResult<(LayoutDiff, i32)> {
    let src = layout
        .pane(pane_id)
        .cloned()
        .ok_or_else(missing_pane)?;
    let col_id = src.column_id.ok_or_else(pane_not_in_column)?;
    let col = layout
        .column(col_id)
        .cloned()
        .ok_or_else(missing_column)?;
    let row = layout.panes_in_column(col_id).len() as u32;

    let new_pane_id = layout.new_id();
    let mut pane = Pane::new(layout.tab_id, kind.to_string(), name.to_string());
    pane.id = new_pane_id;
    pane.column_id = Some(col_id);
    pane.row_idx = row;
    pane.width = Some(col.width);
    pane.height = Some(1.0);
    pane.extra = extra;
    layout.panes.push(pane.clone());

    let mut diff = LayoutDiff::default();
    diff.panes_to_insert.push(pane);
    Ok((diff, new_pane_id))
}

/// Close a pane. A column left without panes is removed.
pub fn close(layout: &mut TabLayout, pane_id: i32) -> LayoutResult<LayoutDiff> {
    let pane = layout.pane(pane_id).cloned().ok_or_else(missing_pane)?;
    let col_id = pane.column_id;
    layout.panes.retain(|p| p.id != pane_id);

    let mut diff = LayoutDiff::default();
    diff.pane_ids_to_delete.push(pane_id);
    remove_empty_column(layout, col_id, &mut diff);
    Ok(diff)
}

/// The pane to focus after a pane is closed — the focus successor.
///
/// Stays in the closed pane's column while it still has panes (the pane that
/// fills the vacated slot: closest row, preferring the pane below), and only
/// jumps to another column once the column becomes empty — picking the
/// nearest pane by Manhattan (column, row) distance, ties to the pane below,
/// then to the right.
pub fn nearest_pane(layout: &TabLayout, src_col_pos: u32, src_row: u32) -> Option<i32> {
    let col_pos: std::collections::HashMap<i32, u32> = layout
        .columns
        .iter()
        .map(|c| (c.id, c.position))
        .collect();
    let pane_col = |p: &Pane| p.column_id.and_then(|cid| col_pos.get(&cid)).copied();

    // 1. The column still has panes: pick the closest row in it, preferring
    //    the pane below (larger row) on ties.
    if let Some(id) = layout
        .panes
        .iter()
        .filter(|p| pane_col(p) == Some(src_col_pos))
        .map(|p| {
            let pr = p.row_idx;
            (pr.abs_diff(src_row), std::cmp::Reverse(pr), p.id)
        })
        .min()
        .map(|(_, _, id)| id)
    {
        return Some(id);
    }

    // 2. The column is empty: nearest pane across columns by (column, row)
    //    Manhattan distance, ties to the pane below, then to the right.
    layout
        .panes
        .iter()
        .map(|p| {
            let pc = pane_col(p).unwrap_or(u32::MAX);
            let pr = p.row_idx;
            let col_dist = pc.abs_diff(src_col_pos);
            let row_dist = pr.abs_diff(src_row);
            (
                col_dist + row_dist,
                col_dist,
                row_dist,
                std::cmp::Reverse(pr),
                std::cmp::Reverse(pc),
                p.id,
            )
        })
        .min()
        .map(|(_, _, _, _, _, id)| id)
}

/// Move a pane one step in the given direction, following the client
/// semantics: up/down swap with the neighbor row, left/right either split the
/// pane out into its own column or move it into the adjacent column.
pub fn move_pane(
    layout: &mut TabLayout,
    pane_id: i32,
    dir: MoveDirection,
) -> LayoutResult<LayoutDiff> {
    let src = layout.pane(pane_id).cloned().ok_or_else(missing_pane)?;
    let src_col_id = src.column_id.ok_or_else(pane_not_in_column)?;
    let src_col_pos = layout
        .column_position(src_col_id)
        .ok_or_else(missing_column)?;
    let col_panes = layout.panes_in_column(src_col_id);
    let row_idx = col_panes
        .iter()
        .position(|p| p.id == pane_id)
        .ok_or_else(missing_pane)? as u32;

    let mut diff = LayoutDiff::default();

    match dir {
        MoveDirection::Up | MoveDirection::Down => {
            let neighbor_idx = match dir {
                MoveDirection::Up => {
                    if row_idx == 0 {
                        return Ok(diff);
                    }
                    row_idx - 1
                }
                _ => {
                    if row_idx + 1 >= col_panes.len() as u32 {
                        return Ok(diff);
                    }
                    row_idx + 1
                }
            };
            let other_id = col_panes[neighbor_idx as usize].id;
            if let Some(pane) = layout.pane_mut(pane_id) {
                pane.row_idx = neighbor_idx;
            }
            diff.mark_pane_updated(pane_id);
            if let Some(other) = layout.pane_mut(other_id) {
                other.row_idx = row_idx;
            }
            diff.mark_pane_updated(other_id);
        }
        MoveDirection::Left => {
            if col_panes.len() > 1 {
                // Split the pane out into a new column to the left.
                let new_col_id = insert_column_at(layout, src_col_pos, DEFAULT_COLUMN_WIDTH, &mut diff);
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(new_col_id);
                    pane.row_idx = 0;
                    pane.height = Some(1.0);
                    pane.width = Some(DEFAULT_COLUMN_WIDTH);
                }
                diff.mark_pane_updated(pane_id);
                reindex_column(layout, src_col_id, &mut diff);
            } else if let Some(target) = adjacent_column(layout, src_col_id, -1) {
                let target_len = layout.panes_in_column(target.id).len() as u32;
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(target.id);
                    pane.row_idx = target_len;
                }
                diff.mark_pane_updated(pane_id);
                remove_empty_column(layout, Some(src_col_id), &mut diff);
            }
            // else: already leftmost — no-op.
        }
        MoveDirection::Right => {
            if col_panes.len() > 1 {
                let new_col_id = insert_column_at(layout, src_col_pos + 1, DEFAULT_COLUMN_WIDTH, &mut diff);
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(new_col_id);
                    pane.row_idx = 0;
                    pane.height = Some(1.0);
                    pane.width = Some(DEFAULT_COLUMN_WIDTH);
                }
                diff.mark_pane_updated(pane_id);
                reindex_column(layout, src_col_id, &mut diff);
            } else if let Some(target) = adjacent_column(layout, src_col_id, 1) {
                let target_len = layout.panes_in_column(target.id).len() as u32;
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(target.id);
                    pane.row_idx = target_len;
                }
                diff.mark_pane_updated(pane_id);
                remove_empty_column(layout, Some(src_col_id), &mut diff);
            }
            // else: already rightmost — no-op.
        }
    }

    Ok(diff)
}

/// Drag-and-drop a pane onto a row edge of a (possibly different) column.
/// Ports the client's `dropPane` semantics, including zone handling, row
/// shifting, and empty-column cleanup.
pub fn drop_pane(
    layout: &mut TabLayout,
    pane_id: i32,
    target: &DropTarget,
) -> LayoutResult<LayoutDiff> {
    let src = layout.pane(pane_id).cloned().ok_or_else(missing_pane)?;
    let src_col_id = src.column_id.ok_or_else(pane_not_in_column)?;
    let t_col = layout
        .column(target.column_id)
        .cloned()
        .ok_or_else(missing_column)?;
    let t_row = target.row_idx;
    let zone = target.zone;

    let mut diff = LayoutDiff::default();

    if src_col_id == t_col.id {
        match zone {
            DropZone::Left | DropZone::Right => {
                let new_col_id = if zone == DropZone::Left {
                    insert_column_at(layout, t_col.position, DEFAULT_COLUMN_WIDTH, &mut diff)
                } else {
                    insert_column_at(layout, t_col.position + 1, DEFAULT_COLUMN_WIDTH, &mut diff)
                };
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(new_col_id);
                    pane.row_idx = 0;
                    pane.height = Some(1.0);
                    pane.width = Some(DEFAULT_COLUMN_WIDTH);
                }
                diff.mark_pane_updated(pane_id);
                reindex_column(layout, src_col_id, &mut diff);
                remove_empty_column(layout, Some(src_col_id), &mut diff);
            }
            DropZone::Top | DropZone::Bottom => {
                let src_row = src.row_idx;
                if src_row == t_row && zone == DropZone::Top {
                    // Dropping a pane on its own top edge — nothing to do.
                    return Ok(diff);
                }
                let new_row = t_row + if zone == DropZone::Bottom { 1 } else { 0 };
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.row_idx = new_row;
                }
                diff.mark_pane_updated(pane_id);
                let neighbors: Vec<(i32, u32)> = layout
                    .panes_in_column(t_col.id)
                    .iter()
                    .filter(|p| p.id != pane_id)
                    .map(|p| (p.id, p.row_idx))
                    .collect();
                for (id, row) in neighbors {
                    let bump = if zone == DropZone::Top {
                        row >= t_row
                    } else {
                        row > t_row
                    };
                    if bump {
                        if let Some(p) = layout.pane_mut(id) {
                            p.row_idx += 1;
                            diff.mark_pane_updated(id);
                        }
                    }
                }
                reindex_column(layout, t_col.id, &mut diff);
            }
        }
    } else {
        match zone {
            DropZone::Left | DropZone::Right => {
                let new_col_id = if zone == DropZone::Left {
                    insert_column_at(layout, t_col.position, DEFAULT_COLUMN_WIDTH, &mut diff)
                } else {
                    insert_column_at(layout, t_col.position + 1, DEFAULT_COLUMN_WIDTH, &mut diff)
                };
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(new_col_id);
                    pane.row_idx = 0;
                    pane.height = Some(1.0);
                    pane.width = Some(DEFAULT_COLUMN_WIDTH);
                }
                diff.mark_pane_updated(pane_id);
                reindex_column(layout, src_col_id, &mut diff);
                remove_empty_column(layout, Some(src_col_id), &mut diff);
            }
            DropZone::Top | DropZone::Bottom => {
                let insert_row = t_row + if zone == DropZone::Bottom { 1 } else { 0 };
                if let Some(pane) = layout.pane_mut(pane_id) {
                    pane.column_id = Some(t_col.id);
                    pane.row_idx = insert_row;
                }
                diff.mark_pane_updated(pane_id);
                let target_panes: Vec<(i32, u32)> = layout
                    .panes_in_column(t_col.id)
                    .iter()
                    .filter(|p| p.id != pane_id)
                    .map(|p| (p.id, p.row_idx))
                    .collect();
                for (id, row) in target_panes {
                    if row >= insert_row {
                        if let Some(p) = layout.pane_mut(id) {
                            p.row_idx += 1;
                            diff.mark_pane_updated(id);
                        }
                    }
                }
                reindex_column(layout, t_col.id, &mut diff);
                reindex_column(layout, src_col_id, &mut diff);
                remove_empty_column(layout, Some(src_col_id), &mut diff);
            }
        }
    }

    Ok(diff)
}

/// Set a pane's height, shifting the delta onto its neighbor so the column's
/// total height stays constant. Clamped to [`MIN_PANE_HEIGHT`].
pub fn resize_pane(layout: &mut TabLayout, pane_id: i32, height: f64) -> LayoutResult<LayoutDiff> {
    let src = layout.pane(pane_id).cloned().ok_or_else(missing_pane)?;
    let col_id = src.column_id.ok_or_else(pane_not_in_column)?;
    let col_panes = layout.panes_in_column(col_id);

    let mut diff = LayoutDiff::default();

    if col_panes.len() < 2 {
        if let Some(pane) = layout.pane_mut(pane_id) {
            pane.height = Some(height.max(MIN_PANE_HEIGHT));
        }
        diff.mark_pane_updated(pane_id);
        return Ok(diff);
    }

    let row = col_panes
        .iter()
        .position(|p| p.id == pane_id)
        .ok_or_else(missing_pane)? as u32;
    let old = src.height.unwrap_or(1.0);
    let new_height = height.max(MIN_PANE_HEIGHT);
    let delta = new_height - old;

    let neighbor_idx = if row + 1 < col_panes.len() as u32 {
        row + 1
    } else {
        row - 1
    };
    let neighbor_id = col_panes[neighbor_idx as usize].id;
    let neighbor_old = layout
        .pane(neighbor_id)
        .and_then(|p| p.height)
        .unwrap_or(1.0);
    if let Some(neighbor) = layout.pane_mut(neighbor_id) {
        neighbor.height = Some((neighbor_old - delta).max(MIN_PANE_HEIGHT));
    }
    diff.mark_pane_updated(neighbor_id);

    if let Some(pane) = layout.pane_mut(pane_id) {
        pane.height = Some(new_height);
    }
    diff.mark_pane_updated(pane_id);

    Ok(diff)
}

/// Set a column's width, clamped to the allowed range, and keep every pane in
/// the column's `width` in sync (the legacy client reads pane width).
pub fn resize_column(
    layout: &mut TabLayout,
    column_id: i32,
    width: f64,
) -> LayoutResult<LayoutDiff> {
    let width = width.clamp(MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH);
    let col = layout
        .column_mut(column_id)
        .ok_or_else(missing_column)?;
    col.width = width;

    let mut diff = LayoutDiff::default();
    diff.mark_column_updated(column_id);

    let pane_ids: Vec<i32> = layout.panes_in_column(column_id).iter().map(|p| p.id).collect();
    for id in pane_ids {
        if let Some(p) = layout.pane_mut(id) {
            if p.width != Some(width) {
                p.width = Some(width);
                diff.mark_pane_updated(id);
            }
        }
    }
    Ok(diff)
}

// ─── Internal helpers ──────────────────────────────────────────────────────

/// Insert a new column at the given position, shifting columns at `>= pos`
/// right. Returns the new column's temporary id.
fn insert_column_at(
    layout: &mut TabLayout,
    pos: u32,
    width: f64,
    diff: &mut LayoutDiff,
) -> i32 {
    for c in layout.columns.iter_mut() {
        if c.position >= pos {
            c.position += 1;
            diff.mark_column_updated(c.id);
        }
    }
    let id = layout.new_id();
    let col = Column {
        id,
        tab_id: layout.tab_id,
        position: pos,
        width,
        created_at: String::new(),
        updated_at: String::new(),
    };
    layout.columns.push(col.clone());
    diff.columns_to_insert.push(col);
    id
}

/// The adjacent column in the given direction (by position order), if any.
fn adjacent_column(layout: &TabLayout, column_id: i32, dir: i32) -> Option<Column> {
    let pos = layout.column_position(column_id)?;
    let candidates: Vec<&Column> = layout
        .columns
        .iter()
        .filter(|c| if dir < 0 { c.position < pos } else { c.position > pos })
        .collect();
    if dir < 0 {
        candidates.into_iter().max_by_key(|c| c.position).cloned()
    } else {
        candidates.into_iter().min_by_key(|c| c.position).cloned()
    }
}

/// Reindex a column's panes to contiguous row indices 0..n (fixing gaps left
/// by moves/drops) and record the panes that changed.
fn reindex_column(layout: &mut TabLayout, column_id: i32, diff: &mut LayoutDiff) {
    let ids: Vec<i32> = layout
        .panes_in_column(column_id)
        .iter()
        .map(|p| p.id)
        .collect();
    for (i, id) in ids.iter().enumerate() {
        if let Some(p) = layout.pane_mut(*id) {
            if p.row_idx != i as u32 {
                p.row_idx = i as u32;
                diff.mark_pane_updated(*id);
            }
        }
    }
}

/// Remove a column if it has no panes left.
fn remove_empty_column(layout: &mut TabLayout, column_id: Option<i32>, diff: &mut LayoutDiff) {
    if let Some(col_id) = column_id {
        if layout.panes_in_column(col_id).is_empty() {
            layout.columns.retain(|c| c.id != col_id);
            diff.column_ids_to_delete.push(col_id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::Column;
    use serde_json::json;

    /// Build an in-memory layout from compact specs:
    /// columns: (id, position, width), panes: (id, column_id, row_idx, height).
    fn build(
        cols: Vec<(i32, u32, f64)>,
        panes: Vec<(i32, i32, u32, f64)>,
    ) -> TabLayout {
        let mut layout = TabLayout::new(1);
        for (id, pos, width) in cols {
            let mut c = Column::new(1, pos, width);
            c.id = id;
            layout.columns.push(c);
        }
        for (id, col, row, height) in panes {
            let mut p = Pane::new(1, "terminal".to_string(), format!("pane{}", id));
            p.id = id;
            p.column_id = Some(col);
            p.row_idx = row;
            p.height = Some(height);
            p.width = Some(0.5);
            layout.panes.push(p);
        }
        layout
    }

    fn col_ids(layout: &TabLayout) -> Vec<i32> {
        layout.columns.iter().map(|c| c.id).collect()
    }

    fn col_pos(layout: &TabLayout, id: i32) -> u32 {
        layout.column(id).unwrap().position
    }

    fn pane_col(layout: &TabLayout, id: i32) -> Option<i32> {
        layout.pane(id).and_then(|p| p.column_id)
    }

    fn pane_row(layout: &TabLayout, id: i32) -> u32 {
        layout.pane(id).unwrap().row_idx
    }

    // ─── new_pane ──────────────────────────────────────────────────────────

    #[test]
    fn new_pane_appends_rightmost_column() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0)]);
        let (diff, pid) = new_pane(&mut layout, "terminal", "", Some(0.4), json!({}), None).unwrap();

        assert_eq!(layout.columns.len(), 2);
        let new_col_id = pane_col(&layout, pid).unwrap();
        assert_ne!(new_col_id, 1);
        assert_eq!(col_pos(&layout, new_col_id), 1);
        assert_eq!(layout.column(new_col_id).unwrap().width, 0.4);
        assert_eq!(pane_row(&layout, pid), 0);
        assert_eq!(diff.panes_to_insert.len(), 1);
        assert_eq!(diff.columns_to_insert.len(), 1);
    }

    // ─── split ─────────────────────────────────────────────────────────────

    #[test]
    fn split_appends_below_column() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let (diff, pid) = split(&mut layout, 10, "terminal", "", json!({})).unwrap();

        assert_eq!(layout.panes_in_column(1).len(), 3);
        assert_eq!(pane_col(&layout, pid), Some(1));
        assert_eq!(pane_row(&layout, pid), 2);
        assert_eq!(diff.panes_to_insert.len(), 1);
    }

    // ─── close ─────────────────────────────────────────────────────────────

    #[test]
    fn close_removes_pane_and_collapses_empty_column() {
        let mut layout =
            build(vec![(1, 0, 0.5), (2, 1, 0.5)], vec![(10, 1, 0, 1.0), (11, 2, 0, 1.0)]);
        let diff = close(&mut layout, 11).unwrap();

        assert_eq!(col_ids(&layout), vec![1]);
        assert_eq!(layout.panes.len(), 1);
        assert_eq!(diff.pane_ids_to_delete, vec![11]);
        assert_eq!(diff.column_ids_to_delete, vec![2]);
    }

    #[test]
    fn close_keeps_column_when_panes_remain() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let diff = close(&mut layout, 11).unwrap();

        assert_eq!(col_ids(&layout), vec![1]);
        assert_eq!(layout.panes.len(), 1);
        assert!(diff.column_ids_to_delete.is_empty());
    }

    // ─── move up/down ──────────────────────────────────────────────────────

    #[test]
    fn move_up_swaps_with_neighbor() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let _ = move_pane(&mut layout, 11, MoveDirection::Up).unwrap();

        assert_eq!(pane_row(&layout, 11), 0);
        assert_eq!(pane_row(&layout, 10), 1);
    }

    #[test]
    fn move_up_at_top_is_noop() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let diff = move_pane(&mut layout, 10, MoveDirection::Up).unwrap();

        assert!(diff.pane_ids_to_update.is_empty());
        assert_eq!(pane_row(&layout, 10), 0);
    }

    #[test]
    fn move_down_swaps_with_neighbor() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let _ = move_pane(&mut layout, 10, MoveDirection::Down).unwrap();

        assert_eq!(pane_row(&layout, 10), 1);
        assert_eq!(pane_row(&layout, 11), 0);
    }

    // ─── move left/right ───────────────────────────────────────────────────

    #[test]
    fn move_left_splits_pane_into_new_column() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let _ = move_pane(&mut layout, 10, MoveDirection::Left).unwrap();

        assert_eq!(layout.columns.len(), 2);
        let new_col = pane_col(&layout, 10).unwrap();
        assert_eq!(col_pos(&layout, new_col), 0); // new column at left edge
        assert_eq!(col_pos(&layout, 1), 1); // src column shifted right
        assert_eq!(pane_row(&layout, 10), 0);
        assert_eq!(layout.panes_in_column(1).len(), 1);
        assert_eq!(pane_row(&layout, 11), 0); // remaining pane reindexed
    }

    #[test]
    fn move_right_splits_pane_into_new_column() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let _ = move_pane(&mut layout, 10, MoveDirection::Right).unwrap();

        assert_eq!(layout.columns.len(), 2);
        let new_col = pane_col(&layout, 10).unwrap();
        assert_eq!(col_pos(&layout, 1), 0);
        assert_eq!(col_pos(&layout, new_col), 1);
        assert_eq!(pane_row(&layout, 10), 0);
        assert_eq!(layout.panes_in_column(1).len(), 1);
    }

    #[test]
    fn move_left_single_pane_joins_previous_column() {
        let mut layout =
            build(vec![(1, 0, 0.5), (2, 1, 0.5)], vec![(10, 1, 0, 1.0), (11, 2, 0, 1.0)]);
        let _ = move_pane(&mut layout, 11, MoveDirection::Left).unwrap();

        assert_eq!(col_ids(&layout), vec![1]);
        assert_eq!(pane_col(&layout, 11), Some(1));
        assert_eq!(pane_row(&layout, 11), 1); // appended below existing pane
        assert_eq!(layout.panes_in_column(1).len(), 2);
    }

    #[test]
    fn move_right_single_pane_joins_next_column() {
        let mut layout =
            build(vec![(1, 0, 0.5), (2, 1, 0.5)], vec![(10, 1, 0, 1.0), (11, 2, 0, 1.0)]);
        let _ = move_pane(&mut layout, 10, MoveDirection::Right).unwrap();

        assert_eq!(col_ids(&layout), vec![2]);
        assert_eq!(pane_col(&layout, 10), Some(2));
        assert_eq!(pane_row(&layout, 10), 1);
        assert_eq!(layout.panes_in_column(2).len(), 2);
    }

    #[test]
    fn move_left_leftmost_is_noop() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0)]);
        let diff = move_pane(&mut layout, 10, MoveDirection::Left).unwrap();

        assert!(diff.pane_ids_to_update.is_empty());
        assert_eq!(layout.columns.len(), 1);
    }

    // ─── drop ──────────────────────────────────────────────────────────────

    #[test]
    fn drop_same_column_bottom_inserts_after_target() {
        let mut layout =
            build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0), (12, 1, 2, 1.0)]);
        let target = DropTarget {
            column_id: 1,
            row_idx: 1,
            zone: DropZone::Bottom,
        };
        let _ = drop_pane(&mut layout, 10, &target).unwrap();

        assert_eq!(pane_row(&layout, 11), 0);
        assert_eq!(pane_row(&layout, 10), 1); // right below pane 11
        assert_eq!(pane_row(&layout, 12), 2);
        assert_eq!(layout.panes_in_column(1).len(), 3);
    }

    #[test]
    fn drop_same_column_top_inserts_before_target() {
        let mut layout =
            build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0), (12, 1, 2, 1.0)]);
        let target = DropTarget {
            column_id: 1,
            row_idx: 2,
            zone: DropZone::Top,
        };
        let _ = drop_pane(&mut layout, 10, &target).unwrap();

        // pane 10 moves above pane 12
        assert_eq!(pane_row(&layout, 11), 0);
        assert_eq!(pane_row(&layout, 10), 1);
        assert_eq!(pane_row(&layout, 12), 2);
    }

    #[test]
    fn drop_cross_column_inserts_at_row_and_collapses_source() {
        let mut layout = build(
            vec![(1, 0, 0.5), (2, 1, 0.5)],
            vec![(10, 1, 0, 1.0), (20, 2, 0, 1.0), (21, 2, 1, 1.0)],
        );
        let target = DropTarget {
            column_id: 2,
            row_idx: 0,
            zone: DropZone::Top,
        };
        let _ = drop_pane(&mut layout, 10, &target).unwrap();

        assert_eq!(pane_col(&layout, 10), Some(2));
        assert_eq!(pane_row(&layout, 10), 0);
        assert_eq!(pane_row(&layout, 20), 1);
        assert_eq!(pane_row(&layout, 21), 2);
        assert_eq!(col_ids(&layout), vec![2]); // empty source column removed
    }

    #[test]
    fn drop_left_creates_new_column() {
        let mut layout = build(
            vec![(1, 0, 0.5), (2, 1, 0.5)],
            vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0), (20, 2, 0, 1.0)],
        );
        let target = DropTarget {
            column_id: 2,
            row_idx: 0,
            zone: DropZone::Left,
        };
        let _ = drop_pane(&mut layout, 20, &target).unwrap();

        let new_col = pane_col(&layout, 20).unwrap();
        assert_ne!(new_col, 2);
        // New column sits immediately left of the target; the emptied source
        // column is removed.
        assert_eq!(col_ids(&layout), vec![1, new_col]);
        assert_eq!(col_pos(&layout, 1), 0);
        assert_eq!(col_pos(&layout, new_col), 1);
        assert_eq!(pane_row(&layout, 20), 0);
    }

    #[test]
    fn drop_right_creates_new_column() {
        let mut layout = build(
            vec![(1, 0, 0.5), (2, 1, 0.5)],
            vec![(10, 1, 0, 1.0), (20, 2, 0, 1.0)],
        );
        let target = DropTarget {
            column_id: 1,
            row_idx: 0,
            zone: DropZone::Right,
        };
        let _ = drop_pane(&mut layout, 20, &target).unwrap();

        let new_col = pane_col(&layout, 20).unwrap();
        assert_ne!(new_col, 2);
        // New column sits immediately right of the target; the emptied source
        // column is removed.
        assert_eq!(col_ids(&layout), vec![1, new_col]);
        assert_eq!(col_pos(&layout, 1), 0);
        assert_eq!(col_pos(&layout, new_col), 1);
    }

    #[test]
    fn drop_on_own_top_edge_is_noop() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let target = DropTarget {
            column_id: 1,
            row_idx: 0,
            zone: DropZone::Top,
        };
        let diff = drop_pane(&mut layout, 10, &target).unwrap();

        assert!(diff.pane_ids_to_update.is_empty());
        assert_eq!(pane_row(&layout, 10), 0);
    }

    // ─── resize ────────────────────────────────────────────────────────────

    #[test]
    fn resize_pane_shifts_neighbor() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 0.4), (11, 1, 1, 0.6)]);
        let diff = resize_pane(&mut layout, 10, 0.7).unwrap();

        assert!((layout.pane(10).unwrap().height.unwrap() - 0.7).abs() < 1e-9);
        assert!((layout.pane(11).unwrap().height.unwrap() - 0.3).abs() < 1e-9);
        assert_eq!(diff.pane_ids_to_update.len(), 2);
    }

    #[test]
    fn resize_pane_clamps_min() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 0.4), (11, 1, 1, 0.6)]);
        let _ = resize_pane(&mut layout, 10, 0.01).unwrap();

        assert_eq!(layout.pane(10).unwrap().height.unwrap(), 0.1);
        assert!((layout.pane(11).unwrap().height.unwrap() - 0.9).abs() < 1e-9);
    }

    #[test]
    fn resize_pane_last_row_shifts_above() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 0.4), (11, 1, 1, 0.6)]);
        let _ = resize_pane(&mut layout, 11, 0.5).unwrap();

        assert!((layout.pane(11).unwrap().height.unwrap() - 0.5).abs() < 1e-9);
        assert!((layout.pane(10).unwrap().height.unwrap() - 0.5).abs() < 1e-9);
    }

    #[test]
    fn resize_column_syncs_pane_widths() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)]);
        let _ = resize_column(&mut layout, 1, 0.75).unwrap();

        assert_eq!(layout.column(1).unwrap().width, 0.75);
        assert_eq!(layout.pane(10).unwrap().width.unwrap(), 0.75);
        assert_eq!(layout.pane(11).unwrap().width.unwrap(), 0.75);
    }

    #[test]
    fn resize_column_clamps() {
        let mut layout = build(vec![(1, 0, 0.5)], vec![(10, 1, 0, 1.0)]);
        let _ = resize_column(&mut layout, 1, 2.0).unwrap();

        assert_eq!(layout.column(1).unwrap().width, 1.0);
        let _ = resize_column(&mut layout, 1, 0.0).unwrap();
        assert_eq!(layout.column(1).unwrap().width, 0.05);
    }

    // ─── nearest_pane ───────────────────────────────────────────────────────

    #[test]
    fn nearest_pane_prefers_the_pane_below_in_same_column() {
        // Closing the middle pane (col 0, row 1) must focus the pane below it
        // (row 2) — the one that slides up into the slot — not the top-left.
        // The closed pane is already gone from the layout, as after `close`.
        let layout = build(
            vec![(1, 0, 0.5), (2, 1, 0.5)],
            vec![(10, 1, 0, 1.0), (12, 1, 2, 1.0), (20, 2, 0, 1.0)],
        );
        assert_eq!(nearest_pane(&layout, 0, 1), Some(12));
    }

    #[test]
    fn nearest_pane_last_row_prefers_the_pane_above() {
        // Closing the last pane of a column (row 2) focuses the pane above.
        // The closed pane is already gone from the layout, as after `close`.
        let layout = build(
            vec![(1, 0, 0.5)],
            vec![(10, 1, 0, 1.0), (11, 1, 1, 1.0)],
        );
        assert_eq!(nearest_pane(&layout, 0, 2), Some(11));
    }

    #[test]
    fn nearest_pane_same_row_adjacent_column_beats_far_column() {
        // Closing a sole pane of the middle column focuses the same-row pane
        // in the nearest column (distance 1) over anything farther away.
        let layout = build(
            vec![(1, 0, 0.3), (2, 1, 0.3), (3, 2, 0.4)],
            vec![(10, 1, 0, 1.0), (11, 2, 1, 1.0), (30, 3, 0, 1.0)],
        );
        assert_eq!(nearest_pane(&layout, 1, 0), Some(11));
    }

    #[test]
    fn nearest_pane_keeps_same_column_even_when_far() {
        // The user rule: stay in the closed pane's column while it still has
        // panes — a far same-column pane beats a same-row pane next door.
        let layout = build(
            vec![(1, 0, 0.5), (2, 1, 0.5)],
            vec![(12, 1, 3, 1.0), (20, 2, 0, 1.0)],
        );
        assert_eq!(nearest_pane(&layout, 0, 0), Some(12));
    }

    #[test]
    fn nearest_pane_right_neighbor_wins_on_tie() {
        // Closing a sole pane of the middle column with same-row panes on
        // both sides: the right neighbor is preferred over the left.
        let layout = build(
            vec![(1, 0, 0.3), (2, 1, 0.3), (3, 2, 0.4)],
            vec![(10, 1, 0, 1.0), (30, 3, 0, 1.0)],
        );
        assert_eq!(nearest_pane(&layout, 1, 0), Some(30));
    }

    #[test]
    fn nearest_pane_empty_layout_returns_none() {
        let layout = build(vec![], vec![]);
        assert_eq!(nearest_pane(&layout, 0, 0), None);
    }
}
