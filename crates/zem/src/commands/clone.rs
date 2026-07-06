use anyhow::{Context, Result};

use crate::db::Database;
use crate::preset;

pub async fn clone_session(db: &Database, session_name: &str) -> Result<i32> {
    let sessions = db.list_sessions().await?;
    let session = sessions
        .iter()
        .find(|s| s.name == *session_name)
        .context(format!("session '{}' not found", session_name))?;

    let owner_user_id = &session.owner_user_id;
    let new_session = db
        .create_session(&format!("{} (clone)", session.name), owner_user_id)
        .await?;

    let workspaces = db.list_workspaces().await?;
    let session_workspaces: Vec<_> = workspaces
        .iter()
        .filter(|w| w.session_id == session.id)
        .collect();

    for ws in &session_workspaces {
        let preset_ws = preset::build_preset_workspace(db, ws).await?;
        preset::create_workspace_from_preset(db, new_session.id, &preset_ws).await?;
    }

    Ok(new_session.id)
}

pub async fn clone_workspace(db: &Database, ws_name: &str, target_session_id: Option<i32>) -> Result<i32> {
    let all_workspaces = db.list_workspaces().await?;
    let ws = all_workspaces
        .iter()
        .find(|w| w.name == *ws_name)
        .context(format!("workspace '{}' not found", ws_name))?;

    let session_id = target_session_id.unwrap_or(ws.session_id);
    let preset_ws = preset::build_preset_workspace(db, ws).await?;

    let mut new_ws = crate::Workspace::new(
        format!("{} (clone)", preset_ws.name),
        session_id,
    );
    new_ws.cwd = preset_ws.cwd.clone();
    new_ws.icon = preset_ws.icon.clone();
    new_ws.position = preset_ws.position;
    new_ws.pinned = preset_ws.pinned;
    let new_ws = db.upsert_workspace(&new_ws).await?;

    for preset_tab in &preset_ws.tabs {
        let tab = db
            .create_tab(new_ws.id, &preset_tab.name, preset_tab.icon.as_deref())
            .await?;
        for preset_pane in &preset_tab.panes {
            preset::create_pane_from_preset(db, tab.id, preset_pane).await?;
        }
    }

    for preset_env in &preset_ws.environments {
        let env = db
            .create_environment(new_ws.id, &preset_env.name)
            .await?;
        for preset_var in &preset_env.variables {
            db.set_variable(new_ws.id, &env.name, &preset_var.key, &preset_var.value)
                .await?;
        }
    }

    for preset_task in &preset_ws.tasks {
        let depends: Vec<String> = serde_json::from_str(&preset_task.depends).unwrap_or_default();
        db.upsert_task(
            new_ws.id,
            &preset_task.name,
            &preset_task.command,
            &preset_task.description,
            &depends,
            &Vec::new(),
        )
        .await?;
    }

    Ok(new_ws.id)
}

pub async fn clone_tab(db: &Database, tab_name: &str, target_ws_id: Option<i32>) -> Result<i32> {
    let all_workspaces = db.list_workspaces().await?;
    let mut all_tabs = Vec::new();
    for ws in &all_workspaces {
        let tabs = db.list_tabs(ws.id).await?;
        all_tabs.extend(tabs);
    }

    let tab = all_tabs
        .iter()
        .find(|t| t.name == *tab_name)
        .context(format!("tab '{}' not found", tab_name))?;

    let ws_id = target_ws_id.unwrap_or(tab.workspace_id);
    let panes = db.list_panes_by_tab(tab.id).await?;

    let new_tab = db
        .create_tab(ws_id, &format!("{} (clone)", tab.name), tab.icon.as_deref())
        .await?;

    for pane in &panes {
        let preset_pane = preset::build_preset_pane(pane);
        preset::create_pane_from_preset(db, new_tab.id, &preset_pane).await?;
    }

    Ok(new_tab.id)
}

pub async fn clone_pane(db: &Database, pane_name: &str, target_tab_id: Option<i32>) -> Result<i32> {
    let all_workspaces = db.list_workspaces().await?;
    let mut all_panes = Vec::new();
    for ws in &all_workspaces {
        let panes = db.list_panes(ws.id).await?;
        all_panes.extend(panes);
    }

    let pane = all_panes
        .iter()
        .find(|p| p.name == *pane_name)
        .context(format!("pane '{}' not found", pane_name))?;

    let tab_id = target_tab_id.unwrap_or(pane.tab_id);
    let preset_pane = preset::build_preset_pane(pane);
    let mut new_pane = crate::Pane {
        id: 0,
        tab_id,
        kind: preset_pane.kind.clone(),
        name: format!("{} (clone)", preset_pane.name),
        icon: preset_pane.icon.clone(),
        description: preset_pane.description.clone(),
        cwd: preset_pane.cwd.clone(),
        status: crate::PaneStatus::Idle,
        width: preset_pane.width,
        height: preset_pane.height,
        position: preset_pane.position,
        column_idx: preset_pane.column_idx,
        row_idx: preset_pane.row_idx,
        extra: preset_pane
            .extra
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(serde_json::Value::Object(serde_json::Map::new())),
        collection: preset_pane.collection.clone(),
        created_at: String::new(),
        updated_at: String::new(),
    };

    let all_panes_in_tab = db.list_panes_by_tab(tab_id).await?;
    new_pane.position = all_panes_in_tab.len() as u32;

    let result = db.upsert_pane(&new_pane).await?;
    Ok(result.id)
}
