//! Floating desktop engine: every pane is a window on the tab viewport.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::tiling::{FloatRect, MIN_FLOAT_SIZE};
use super::{EngineCommand, HostPaneFlags, LayoutError, LayoutResult, Presentation};

const DEFAULT_W: f64 = 0.46;
const DEFAULT_H: f64 = 0.52;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Window {
    id: i32,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    #[serde(default)]
    z: i32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct FloatingDocument {
    #[serde(default)]
    windows: Vec<Window>,
    #[serde(default)]
    next_z: i32,
}

fn parse(document: &Value) -> FloatingDocument {
    if document.is_null() || document.as_object().is_some_and(|o| o.is_empty()) {
        return FloatingDocument::default();
    }
    serde_json::from_value(document.clone()).unwrap_or_default()
}

fn to_value(doc: &FloatingDocument) -> Value {
    serde_json::to_value(doc).unwrap_or_else(|_| json!({ "windows": [] }))
}

fn clamp_rect(x: f64, y: f64, w: f64, h: f64) -> (f64, f64, f64, f64) {
    let w = w.clamp(MIN_FLOAT_SIZE, 1.0);
    let h = h.clamp(MIN_FLOAT_SIZE, 1.0);
    let x = x.clamp(0.0, (1.0 - w).max(0.0));
    let y = y.clamp(0.0, (1.0 - h).max(0.0));
    (x, y, w, h)
}

fn hint_size(hint: &Value) -> (f64, f64) {
    let w = hint
        .get("w")
        .or_else(|| hint.get("width"))
        .and_then(|v| v.as_f64())
        .unwrap_or(DEFAULT_W);
    let h = hint
        .get("h")
        .or_else(|| hint.get("height"))
        .and_then(|v| v.as_f64())
        .unwrap_or(DEFAULT_H);
    (w, h)
}

fn cascade(index: usize, w: f64, h: f64) -> (f64, f64, f64, f64) {
    let offset = (index as f64) * 0.04;
    clamp_rect(0.08 + offset, 0.08 + offset, w, h)
}

fn max_z(doc: &FloatingDocument) -> i32 {
    doc.windows
        .iter()
        .map(|w| w.z)
        .max()
        .unwrap_or(0)
        .max(doc.next_z)
}

fn tile_windows(doc: &mut FloatingDocument) {
    let n = doc.windows.len();
    if n == 0 {
        return;
    }
    let cols = (n as f64).sqrt().ceil() as usize;
    let rows = n.div_ceil(cols);
    let w = 1.0 / cols as f64;
    let h = 1.0 / rows as f64;
    for (i, window) in doc.windows.iter_mut().enumerate() {
        let col = i % cols;
        let row = i / cols;
        let (x, y, nw, nh) = clamp_rect(col as f64 * w, row as f64 * h, w, h);
        window.x = x;
        window.y = y;
        window.w = nw;
        window.h = nh;
    }
}

pub fn init(pane_ids: &[i32]) -> LayoutResult<Value> {
    let mut doc = FloatingDocument::default();
    for id in pane_ids {
        place_window(&mut doc, *id);
    }
    Ok(to_value(&doc))
}

fn place_window(doc: &mut FloatingDocument, pane_id: i32) {
    if doc.windows.iter().any(|w| w.id == pane_id) {
        return;
    }
    place_window_sized(doc, pane_id, DEFAULT_W, DEFAULT_H);
}

fn place_window_sized(doc: &mut FloatingDocument, pane_id: i32, width: f64, height: f64) {
    if doc.windows.iter().any(|w| w.id == pane_id) {
        return;
    }
    let (x, y, w, h) = cascade(doc.windows.len(), width, height);
    let z = max_z(doc) + 1;
    doc.next_z = z;
    doc.windows.push(Window {
        id: pane_id,
        x,
        y,
        w,
        h,
        z,
    });
}

pub fn place(document: &Value, pane_id: i32, hint: &Value) -> LayoutResult<Value> {
    let mut doc = parse(document);
    let (w, h) = hint_size(hint);
    place_window_sized(&mut doc, pane_id, w, h);
    Ok(to_value(&doc))
}

pub fn remove(document: &Value, pane_id: i32) -> LayoutResult<Value> {
    let mut doc = parse(document);
    doc.windows.retain(|w| w.id != pane_id);
    Ok(to_value(&doc))
}

pub fn apply(
    document: &Value,
    flags: &[(i32, HostPaneFlags)],
    command: &EngineCommand,
) -> LayoutResult<Value> {
    let mut doc = parse(document);
    for (id, _) in flags {
        place_window(&mut doc, *id);
    }
    let payload = &command.payload;
    match command.op.as_str() {
        "set_rect" | "set_float_rect" => {
            let pane_id = json_i32(payload, "pane_id")?;
            let rect: FloatRect = serde_json::from_value(
                payload
                    .get("rect")
                    .cloned()
                    .ok_or_else(|| LayoutError("rect is required".into()))?,
            )
            .map_err(|e| LayoutError(e.to_string()))?;
            let window = doc
                .windows
                .iter_mut()
                .find(|w| w.id == pane_id)
                .ok_or_else(|| LayoutError("pane not found".into()))?;
            let (x, y, w, h) = clamp_rect(rect.x, rect.y, rect.w, rect.h);
            window.x = x;
            window.y = y;
            window.w = w;
            window.h = h;
        }
        "raise" => {
            let pane_id = json_i32(payload, "pane_id")?;
            let z = max_z(&doc) + 1;
            let window = doc
                .windows
                .iter_mut()
                .find(|w| w.id == pane_id)
                .ok_or_else(|| LayoutError("pane not found".into()))?;
            window.z = z;
            doc.next_z = z;
        }
        "cascade" => {
            for (i, window) in doc.windows.iter_mut().enumerate() {
                let (x, y, w, h) = cascade(i, DEFAULT_W, DEFAULT_H);
                window.x = x;
                window.y = y;
                window.w = w;
                window.h = h;
            }
        }
        "tile" => {
            tile_windows(&mut doc);
        }
        other => return Err(LayoutError(format!("unknown floating command '{other}'"))),
    }
    Ok(to_value(&doc))
}

pub fn present(document: &Value, flags: &[(i32, HostPaneFlags)]) -> LayoutResult<Presentation> {
    let doc = parse(document);
    let hidden: Vec<i32> = flags
        .iter()
        .filter(|(_, f)| f.minimized)
        .map(|(id, _)| *id)
        .collect();
    let mut windows = doc.windows.clone();
    windows.sort_by_key(|w| w.z);
    let mut order: Vec<i32> = windows
        .iter()
        .map(|w| w.id)
        .filter(|id| !hidden.contains(id))
        .collect();
    for (id, _) in flags {
        if !order.contains(id) && !hidden.contains(id) {
            order.push(*id);
        }
    }
    Ok(Presentation { order, hidden })
}

fn json_i32(payload: &Value, key: &str) -> LayoutResult<i32> {
    payload
        .get(key)
        .and_then(|v| v.as_i64())
        .map(|v| v as i32)
        .ok_or_else(|| LayoutError(format!("{key} is required")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn init_cascades_windows() {
        let doc = init(&[1, 2]).unwrap();
        let parsed = parse(&doc);
        assert_eq!(parsed.windows.len(), 2);
        assert_ne!(parsed.windows[0].x, parsed.windows[1].x);
    }

    #[test]
    fn raise_puts_window_on_top() {
        let doc = init(&[1, 2]).unwrap();
        let next = apply(
            &doc,
            &[],
            &EngineCommand {
                op: "raise".into(),
                payload: json!({ "pane_id": 1 }),
            },
        )
        .unwrap();
        let parsed = parse(&next);
        let z1 = parsed.windows.iter().find(|w| w.id == 1).unwrap().z;
        let z2 = parsed.windows.iter().find(|w| w.id == 2).unwrap().z;
        assert!(z1 > z2);
    }

    #[test]
    fn tile_fills_the_viewport() {
        let doc = init(&[1, 2, 3, 4]).unwrap();
        let next = apply(
            &doc,
            &[],
            &EngineCommand {
                op: "tile".into(),
                payload: json!({}),
            },
        )
        .unwrap();
        let parsed = parse(&next);
        assert_eq!(parsed.windows.len(), 4);
        assert!((parsed.windows[0].w - 0.5).abs() < 1e-9);
        assert!((parsed.windows[0].h - 0.5).abs() < 1e-9);
        assert!((parsed.windows[3].x - 0.5).abs() < 1e-9);
        assert!((parsed.windows[3].y - 0.5).abs() < 1e-9);
    }

    #[test]
    fn place_honors_size_hint() {
        let doc = init(&[]).unwrap();
        let next = place(&doc, 1, &json!({ "w": 0.3, "h": 0.4 })).unwrap();
        let parsed = parse(&next);
        assert_eq!(parsed.windows.len(), 1);
        assert!((parsed.windows[0].w - 0.3).abs() < f64::EPSILON);
        assert!((parsed.windows[0].h - 0.4).abs() < f64::EPSILON);
    }
}
