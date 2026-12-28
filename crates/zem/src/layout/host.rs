//! Host-side layout orchestration: load a tab document, run an engine, persist.

use serde_json::{json, Value};

use super::{
    builtin_apply, builtin_init, builtin_place, builtin_present, builtin_remove, is_builtin,
    pane_ids_in_document, validate_document, EngineCommand, HostPaneFlags, LayoutError,
    LayoutResult, Presentation,
};
use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::types::{Pane, Tab};

pub struct LoadedLayout {
    pub tab: Tab,
    pub panes: Vec<Pane>,
    pub document: Value,
    pub flags: Vec<(i32, HostPaneFlags)>,
}

impl LoadedLayout {
    pub fn pane_ids(&self) -> Vec<i32> {
        self.panes.iter().map(|p| p.id).collect()
    }
}

pub async fn load(
    db: &Database,
    tab_id: i32,
    addons: Option<&AddonManager>,
) -> anyhow::Result<LoadedLayout> {
    let tab = db
        .get_tab(tab_id)
        .await?
        .ok_or_else(|| anyhow::anyhow!("tab not found"))?;
    let panes = db.list_panes_by_tab(tab_id).await?;
    let mut document = db.get_layout_document(tab_id).await?;
    let flags: Vec<(i32, HostPaneFlags)> =
        panes.iter().map(|p| (p.id, HostPaneFlags::of(p))).collect();
    if document_is_empty(&document) {
        let ids: Vec<i32> = panes.iter().map(|p| p.id).collect();
        if let Ok(next) = init_engine(addons, &tab.layout_type, &ids).await {
            document = next;
            db.save_layout_document(tab_id, &document, false).await?;
        }
    }
    Ok(LoadedLayout {
        tab,
        panes,
        document,
        flags,
    })
}

/// Host-readable placement used when the tab's engine cannot present.
pub fn fallback_present(flags: &[(i32, HostPaneFlags)]) -> Presentation {
    let mut order = Vec::new();
    let mut hidden = Vec::new();
    for (id, flag) in flags {
        if flag.minimized {
            hidden.push(*id);
        } else {
            order.push(*id);
        }
    }
    Presentation { order, hidden }
}

fn document_is_empty(document: &Value) -> bool {
    document.is_null() || document.as_object().is_some_and(|o| o.is_empty())
}

pub async fn engine_available(addons: &AddonManager, layout_type: &str) -> bool {
    is_builtin(layout_type) || addons.has_layout(layout_type)
}

/// The layout engine a new tab starts on: the session's override first, then
/// the server-wide default, each only when this server can run it, otherwise
/// the built-in tiling engine. A stored add-on layout whose add-on is not
/// loaded must not strand a new tab on an engine that cannot render it.
pub async fn default_layout_for_new_tab(
    db: &Database,
    addons: &AddonManager,
    session_default: Option<&str>,
) -> String {
    let server_default = db
        .default_layout_type()
        .await
        .unwrap_or_else(|_| super::LAYOUT_TYPE_TILING.to_string());
    for candidate in [session_default, Some(server_default.as_str())]
        .into_iter()
        .flatten()
    {
        let candidate = candidate.trim();
        if !candidate.is_empty() && engine_available(addons, candidate).await {
            return candidate.to_string();
        }
    }
    super::LAYOUT_TYPE_TILING.to_string()
}

pub async fn init_engine(
    addons: Option<&AddonManager>,
    layout_type: &str,
    pane_ids: &[i32],
) -> LayoutResult<Value> {
    if is_builtin(layout_type) {
        return builtin_init(layout_type, pane_ids);
    }
    let addons =
        addons.ok_or_else(|| LayoutError(format!("unsupported layout type '{layout_type}'")))?;
    addon_call(
        addons,
        layout_type,
        "layout_init",
        json!({ "pane_ids": pane_ids }),
    )
    .await
    .and_then(|v| document_from_addon(v))
}

pub async fn apply_engine(
    addons: &AddonManager,
    layout_type: &str,
    document: &Value,
    flags: &[(i32, HostPaneFlags)],
    command: &EngineCommand,
) -> LayoutResult<Value> {
    if is_builtin(layout_type) {
        return builtin_apply(layout_type, document, flags, command);
    }
    addon_call(
        addons,
        layout_type,
        "layout_apply",
        json!({
            "document": document,
            "flags": flags_json(flags),
            "command": command,
        }),
    )
    .await
    .and_then(document_from_addon)
}

pub async fn place_engine(
    addons: &AddonManager,
    layout_type: &str,
    document: &Value,
    pane_id: i32,
    hint: &Value,
) -> LayoutResult<Value> {
    if is_builtin(layout_type) {
        return builtin_place(layout_type, document, pane_id, hint);
    }
    addon_call(
        addons,
        layout_type,
        "layout_place",
        json!({ "document": document, "pane_id": pane_id, "hint": hint }),
    )
    .await
    .and_then(document_from_addon)
}

pub async fn remove_engine(
    addons: &AddonManager,
    layout_type: &str,
    document: &Value,
    pane_id: i32,
) -> LayoutResult<Value> {
    if is_builtin(layout_type) {
        return builtin_remove(layout_type, document, pane_id);
    }
    addon_call(
        addons,
        layout_type,
        "layout_remove",
        json!({ "document": document, "pane_id": pane_id }),
    )
    .await
    .and_then(document_from_addon)
}

pub async fn present_engine(
    addons: &AddonManager,
    layout_type: &str,
    document: &Value,
    flags: &[(i32, HostPaneFlags)],
) -> LayoutResult<Presentation> {
    if is_builtin(layout_type) {
        return builtin_present(layout_type, document, flags);
    }
    let value = addon_call(
        addons,
        layout_type,
        "layout_present",
        json!({ "document": document, "flags": flags_json(flags) }),
    )
    .await?;
    serde_json::from_value(value).map_err(|e| LayoutError(e.to_string()))
}

pub async fn persist(
    db: &Database,
    tab_id: i32,
    document: &Value,
    panes: &[Pane],
    presentation: &Presentation,
) -> anyhow::Result<()> {
    validate_document(
        document,
        &panes.iter().map(|p| p.id).collect::<Vec<_>>(),
        presentation,
    )
    .map_err(|e| anyhow::anyhow!(e.0))?;
    db.save_layout_document(tab_id, document, true).await?;
    Ok(())
}

/// Keep the current engine document, then restore the target engine's last
/// document when the tab has used that engine before. Panes added or closed
/// while another engine was active are reconciled into the restored document.
pub async fn document_for_engine_switch(
    db: &Database,
    addons: Option<&AddonManager>,
    loaded: &LoadedLayout,
    layout_type: &str,
) -> LayoutResult<Value> {
    let mut stash = db
        .get_layout_stash(loaded.tab.id)
        .await
        .map_err(|e| LayoutError(e.to_string()))?;
    if !stash.is_object() {
        stash = json!({});
    }
    if let Some(map) = stash.as_object_mut() {
        map.insert(loaded.tab.layout_type.clone(), loaded.document.clone());
    }
    db.save_layout_stash(loaded.tab.id, &stash)
        .await
        .map_err(|e| LayoutError(e.to_string()))?;

    let pane_ids = loaded.pane_ids();
    let saved = stash.get(layout_type).cloned().filter(|document| {
        !document.is_null() && !document.as_object().is_some_and(|o| o.is_empty())
    });
    let document = match saved {
        Some(saved) => {
            match reconcile_document(addons, layout_type, saved, &pane_ids, &loaded.flags).await {
                Ok(document) => document,
                Err(_) => init_engine(addons, layout_type, &pane_ids).await?,
            }
        }
        None => init_engine(addons, layout_type, &pane_ids).await?,
    };
    Ok(document)
}

async fn reconcile_document(
    addons: Option<&AddonManager>,
    layout_type: &str,
    mut document: Value,
    pane_ids: &[i32],
    flags: &[(i32, HostPaneFlags)],
) -> LayoutResult<Value> {
    let known: std::collections::HashSet<i32> = pane_ids.iter().copied().collect();
    for id in pane_ids_in_document(&document) {
        if !known.contains(&id) {
            document = remove_engine_opt(addons, layout_type, &document, id).await?;
        }
    }
    let placed: std::collections::HashSet<i32> =
        pane_ids_in_document(&document).into_iter().collect();
    for id in pane_ids {
        if !placed.contains(id) {
            document = place_engine_opt(addons, layout_type, &document, *id, &json!({})).await?;
        }
    }
    let presentation = present_engine_opt(addons, layout_type, &document, flags).await?;
    validate_document(&document, pane_ids, &presentation)?;
    Ok(document)
}

async fn place_engine_opt(
    addons: Option<&AddonManager>,
    layout_type: &str,
    document: &Value,
    pane_id: i32,
    hint: &Value,
) -> LayoutResult<Value> {
    if is_builtin(layout_type) {
        return builtin_place(layout_type, document, pane_id, hint);
    }
    let addons =
        addons.ok_or_else(|| LayoutError(format!("unsupported layout type '{layout_type}'")))?;
    place_engine(addons, layout_type, document, pane_id, hint).await
}

async fn remove_engine_opt(
    addons: Option<&AddonManager>,
    layout_type: &str,
    document: &Value,
    pane_id: i32,
) -> LayoutResult<Value> {
    if is_builtin(layout_type) {
        return builtin_remove(layout_type, document, pane_id);
    }
    let addons =
        addons.ok_or_else(|| LayoutError(format!("unsupported layout type '{layout_type}'")))?;
    remove_engine(addons, layout_type, document, pane_id).await
}

async fn present_engine_opt(
    addons: Option<&AddonManager>,
    layout_type: &str,
    document: &Value,
    flags: &[(i32, HostPaneFlags)],
) -> LayoutResult<Presentation> {
    if is_builtin(layout_type) {
        return builtin_present(layout_type, document, flags);
    }
    let addons =
        addons.ok_or_else(|| LayoutError(format!("unsupported layout type '{layout_type}'")))?;
    present_engine(addons, layout_type, document, flags).await
}

fn flags_json(flags: &[(i32, HostPaneFlags)]) -> Value {
    let mut map = serde_json::Map::new();
    for (id, flag) in flags {
        map.insert(id.to_string(), flag.to_json());
    }
    Value::Object(map)
}

fn document_from_addon(value: Value) -> LayoutResult<Value> {
    if value.get("document").is_some() {
        Ok(value.get("document").cloned().unwrap_or(json!({})))
    } else {
        Ok(value)
    }
}

async fn addon_call(
    addons: &AddonManager,
    layout_type: &str,
    method: &str,
    params: Value,
) -> LayoutResult<Value> {
    addons
        .layout_request(layout_type, method, params)
        .await
        .map_err(|e| LayoutError(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::addon_manager::AddonManager;
    use crate::layout::{DEFAULT_LAYOUT_SETTING_KEY, LAYOUT_TYPE_FLOATING, LAYOUT_TYPE_TILING};

    async fn test_db() -> Database {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let seq = SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let path = format!("/tmp/zem_layout_default_test_{}_{}.db", std::process::id(), seq);
        let _ = std::fs::remove_file(&path);
        let db = Database::new(&path).await.unwrap();
        db.migrate().await.unwrap();
        db
    }

    #[tokio::test]
    async fn new_tab_layout_follows_the_server_default() {
        let db = test_db().await;
        let addons = AddonManager::empty();
        assert_eq!(
            default_layout_for_new_tab(&db, &addons, None).await,
            LAYOUT_TYPE_TILING
        );

        db.set_setting(DEFAULT_LAYOUT_SETTING_KEY, LAYOUT_TYPE_FLOATING)
            .await
            .unwrap();
        assert_eq!(
            default_layout_for_new_tab(&db, &addons, None).await,
            LAYOUT_TYPE_FLOATING
        );

        // A stored add-on layout whose add-on is not loaded falls back to
        // tiling instead of stranding the new tab on a missing engine.
        db.set_setting(DEFAULT_LAYOUT_SETTING_KEY, "acme:layout")
            .await
            .unwrap();
        assert_eq!(
            default_layout_for_new_tab(&db, &addons, None).await,
            LAYOUT_TYPE_TILING
        );
    }

    #[tokio::test]
    async fn session_override_wins_over_the_server_default() {
        let db = test_db().await;
        let addons = AddonManager::empty();
        let mut session = db
            .upsert_session(&crate::Session::new("workspace".into()))
            .await
            .unwrap();
        session.default_layout_type = Some(LAYOUT_TYPE_FLOATING.to_string());
        let session = db.upsert_session(&session).await.unwrap();
        assert_eq!(
            session.default_layout_type.as_deref(),
            Some(LAYOUT_TYPE_FLOATING)
        );

        db.set_setting(DEFAULT_LAYOUT_SETTING_KEY, LAYOUT_TYPE_TILING)
            .await
            .unwrap();
        assert_eq!(
            default_layout_for_new_tab(&db, &addons, session.default_layout_type.as_deref()).await,
            LAYOUT_TYPE_FLOATING
        );

        // An override whose engine is unavailable falls through to the server
        // default instead of stranding the new tab.
        db.set_setting(DEFAULT_LAYOUT_SETTING_KEY, LAYOUT_TYPE_FLOATING)
            .await
            .unwrap();
        assert_eq!(
            default_layout_for_new_tab(&db, &addons, Some("acme:layout")).await,
            LAYOUT_TYPE_FLOATING
        );

        // Clearing the override returns to inheriting the server default.
        let mut cleared = session.clone();
        cleared.default_layout_type = None;
        let cleared = db.upsert_session(&cleared).await.unwrap();
        assert_eq!(cleared.default_layout_type, None);
    }

    #[tokio::test]
    async fn a_new_tab_stores_the_resolved_layout_type() {
        let db = test_db().await;
        let addons = AddonManager::empty();
        let session = db
            .upsert_session(&crate::Session::new("workspace".into()))
            .await
            .unwrap();
        db.set_setting(DEFAULT_LAYOUT_SETTING_KEY, LAYOUT_TYPE_FLOATING)
            .await
            .unwrap();

        let layout_type = default_layout_for_new_tab(&db, &addons, None).await;
        let tab = db
            .create_tab_with_layout(session.id, "Tab", None, &layout_type)
            .await
            .unwrap();
        assert_eq!(
            db.get_tab(tab.id).await.unwrap().unwrap().layout_type,
            LAYOUT_TYPE_FLOATING
        );

        // `create_tab` keeps the built-in tiling default for presets and other
        // internal callers.
        let plain = db.create_tab(session.id, "Plain", None).await.unwrap();
        assert_eq!(
            db.get_tab(plain.id).await.unwrap().unwrap().layout_type,
            LAYOUT_TYPE_TILING
        );
    }
}
