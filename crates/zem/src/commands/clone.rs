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
