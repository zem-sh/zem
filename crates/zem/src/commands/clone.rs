use anyhow::{Context, Result};

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::preset;

pub async fn clone_session_by_id(
    db: &Database,
    addon_manager: &AddonManager,
    session_id: i32,
) -> Result<i32> {
    let session = db
        .get_session(session_id)
        .await?
        .context(format!("session '{}' not found", session_id))?;

    let mut preset_session = preset::build_preset_session(db, &session).await?;
    preset_session.name = format!("{} (clone)", preset_session.name);

    let new_session = preset::create_session_from_preset(db, addon_manager, &preset_session).await?;

    Ok(new_session.id)
}

pub async fn clone_session(
    db: &Database,
    addon_manager: &AddonManager,
    session_name: &str,
) -> Result<i32> {
    let all_sessions = db.list_sessions().await?;
    let session = all_sessions
        .iter()
        .find(|p| p.name == *session_name)
        .context(format!("session '{}' not found", session_name))?;

    clone_session_by_id(db, addon_manager, session.id).await
}

pub async fn clone_tab_by_id(
    db: &Database,
    addon_manager: &AddonManager,
    tab_id: i32,
) -> Result<i32> {
    let tab = db
        .get_tab(tab_id)
        .await?
        .context(format!("tab '{}' not found", tab_id))?;
    let panes = db.list_panes_by_tab(tab.id).await?;

    let new_tab = db
        .create_tab(
            tab.session_id,
            &format!("{} (clone)", tab.name),
            tab.icon.as_deref(),
        )
        .await?;

    for pane in &panes {
        let preset_pane = preset::build_preset_pane(db, pane).await?;
        preset::create_pane_from_preset(db, addon_manager, new_tab.id, &preset_pane).await?;
    }

    Ok(new_tab.id)
}

pub async fn clone_tab(
    db: &Database,
    addon_manager: &AddonManager,
    tab_name: &str,
    target_session_id: Option<i32>,
) -> Result<i32> {
    let all_sessions = db.list_sessions().await?;
    let mut all_tabs = Vec::new();
    for session in &all_sessions {
        let tabs = db.list_tabs(session.id).await?;
        all_tabs.extend(tabs);
    }

    let tab = all_tabs
        .iter()
        .find(|t| t.name == *tab_name)
        .context(format!("tab '{}' not found", tab_name))?;

    let session_id = target_session_id.unwrap_or(tab.session_id);
    let panes = db.list_panes_by_tab(tab.id).await?;

    let new_tab = db
        .create_tab(
            session_id,
            &format!("{} (clone)", tab.name),
            tab.icon.as_deref(),
        )
        .await?;

    for pane in &panes {
        let preset_pane = preset::build_preset_pane(db, pane).await?;
        preset::create_pane_from_preset(db, addon_manager, new_tab.id, &preset_pane).await?;
    }

    Ok(new_tab.id)
}

pub async fn clone_pane_by_id(
    db: &Database,
    addon_manager: &AddonManager,
    pane_id: i32,
) -> Result<i32> {
    let pane = db
        .get_pane(pane_id)
        .await?
        .context(format!("pane '{}' not found", pane_id))?;

    if !addon_manager.has_pane_id(&pane.kind) {
        return Err(anyhow::anyhow!("unknown pane id '{}'", pane.kind));
    }

    let tab_id = pane.tab_id;
    let preset_pane = preset::build_preset_pane(db, &pane).await?;
    let all_panes_in_tab = db.list_panes_by_tab(tab_id).await?;

    // Place the clone in a new rightmost column (new tile), not as a split-down.
    let max_col_position = db
        .list_columns(tab_id)
        .await?
        .iter()
        .map(|c| c.position)
        .max()
        .unwrap_or(0);
    let column = db
        .ensure_column_for_position(
            tab_id,
            max_col_position + 1,
            preset_pane.width.unwrap_or(0.5),
        )
        .await?;

    let new_pane = crate::Pane {
        id: 0,
        tab_id,
        kind: preset_pane.kind.clone(),
        name: preset_pane.name.clone(),
        icon: preset_pane.icon.clone(),
        description: preset_pane.description.clone(),
        cwd: preset_pane.cwd.clone(),
        status: crate::PaneStatus::Idle,
        width: preset_pane.width,
        height: preset_pane.height,
        position: all_panes_in_tab.len() as u32,
        column_id: Some(column.id),
        row_idx: 0,
        extra: preset_pane
            .extra
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(serde_json::Value::Object(serde_json::Map::new())),
        collection: preset_pane.collection.clone(),
        collections: Vec::new(),
        pinned: false,
        created_at: String::new(),
        updated_at: String::new(),
        temp_name: None,
        temp_icon: None,
        resolved_name: None,
        resolved_icon: None,
    };

    let result = db.upsert_pane(&new_pane).await?;
    if !preset_pane.collections.is_empty() {
        db.set_pane_collections(result.id, &preset_pane.collections)
            .await?;
    }
    Ok(result.id)
}

pub async fn clone_pane(
    db: &Database,
    addon_manager: &AddonManager,
    pane_name: &str,
    target_tab_id: Option<i32>,
) -> Result<i32> {
    let all_sessions = db.list_sessions().await?;
    let mut all_panes = Vec::new();
    for session in &all_sessions {
        let panes = db.list_panes(session.id).await?;
        all_panes.extend(panes);
    }

    let pane = all_panes
        .iter()
        .find(|p| p.name == *pane_name)
        .context(format!("pane '{}' not found", pane_name))?;

    if !addon_manager.has_pane_id(&pane.kind) {
        return Err(anyhow::anyhow!("unknown pane id '{}'", pane.kind));
    }

    let tab_id = target_tab_id.unwrap_or(pane.tab_id);
    let preset_pane = preset::build_preset_pane(db, pane).await?;
    let all_panes_in_tab = db.list_panes_by_tab(tab_id).await?;

    // Place the clone in a new rightmost column (new tile), not as a split-down.
    let max_col_position = db
        .list_columns(tab_id)
        .await?
        .iter()
        .map(|c| c.position)
        .max()
        .unwrap_or(0);
    let column = db
        .ensure_column_for_position(
            tab_id,
            max_col_position + 1,
            preset_pane.width.unwrap_or(0.5),
        )
        .await?;

    let new_pane = crate::Pane {
        id: 0,
        tab_id,
        kind: preset_pane.kind.clone(),
        name: preset_pane.name.clone(),
        icon: preset_pane.icon.clone(),
        description: preset_pane.description.clone(),
        cwd: preset_pane.cwd.clone(),
        status: crate::PaneStatus::Idle,
        width: preset_pane.width,
        height: preset_pane.height,
        position: all_panes_in_tab.len() as u32,
        column_id: Some(column.id),
        row_idx: 0,
        extra: preset_pane
            .extra
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(serde_json::Value::Object(serde_json::Map::new())),
        collection: preset_pane.collection.clone(),
        collections: Vec::new(),
        pinned: false,
        created_at: String::new(),
        updated_at: String::new(),
        temp_name: None,
        temp_icon: None,
        resolved_name: None,
        resolved_icon: None,
    };

    let result = db.upsert_pane(&new_pane).await?;
    if !preset_pane.collections.is_empty() {
        db.set_pane_collections(result.id, &preset_pane.collections)
            .await?;
    }
    Ok(result.id)
}
