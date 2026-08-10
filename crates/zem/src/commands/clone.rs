use anyhow::{Context, Result};

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::preset;

pub async fn clone_workspace_by_id(
    db: &Database,
    addon_manager: &AddonManager,
    workspace_id: i32,
) -> Result<i32> {
    let workspace = db
        .get_workspace(workspace_id)
        .await?
        .context(format!("workspace '{}' not found", workspace_id))?;

    let owner_user_id = &workspace.owner_user_id;
    let new_workspace = db
        .create_workspace(&format!("{} (clone)", workspace.name), owner_user_id, None)
        .await?;

    let projects = db.list_projects().await?;
    let workspace_projects: Vec<_> = projects
        .iter()
        .filter(|p| p.workspace_id == workspace.id)
        .collect();

    for project in &workspace_projects {
        let preset_project = preset::build_preset_project(db, project).await?;
        preset::create_project_from_preset(db, addon_manager, new_workspace.id, &preset_project)
            .await?;
    }

    Ok(new_workspace.id)
}

pub async fn clone_workspace(
    db: &Database,
    addon_manager: &AddonManager,
    workspace_name: &str,
) -> Result<i32> {
    let workspaces = db.list_workspaces().await?;
    let workspace = workspaces
        .iter()
        .find(|s| s.name == *workspace_name)
        .context(format!("workspace '{}' not found", workspace_name))?;
    clone_workspace_by_id(db, addon_manager, workspace.id).await
}

pub async fn clone_project_by_id(
    db: &Database,
    addon_manager: &AddonManager,
    project_id: i32,
) -> Result<i32> {
    let project = db
        .get_project(project_id)
        .await?
        .context(format!("project '{}' not found", project_id))?;

    let mut preset_project = preset::build_preset_project(db, &project).await?;
    preset_project.name = format!("{} (clone)", preset_project.name);

    let workspace_id = project.workspace_id;
    let new_project =
        preset::create_project_from_preset(db, addon_manager, workspace_id, &preset_project)
            .await?;

    Ok(new_project.id)
}

pub async fn clone_project(
    db: &Database,
    addon_manager: &AddonManager,
    project_name: &str,
    target_workspace_id: Option<i32>,
) -> Result<i32> {
    let all_projects = db.list_projects().await?;
    let project = all_projects
        .iter()
        .find(|p| p.name == *project_name)
        .context(format!("project '{}' not found", project_name))?;

    let mut preset_project = preset::build_preset_project(db, project).await?;
    preset_project.name = format!("{} (clone)", preset_project.name);

    let workspace_id = if let Some(wid) = target_workspace_id {
        wid
    } else {
        let workspaces = db.list_workspaces().await?;
        let owner_user_id = workspaces
            .first()
            .map(|s| s.owner_user_id.as_str())
            .unwrap_or("default");
        let ws = db
            .create_workspace(
                &format!("{} clone", preset_project.name),
                owner_user_id,
                None,
            )
            .await?;
        ws.id
    };

    preset::create_project_from_preset(db, addon_manager, workspace_id, &preset_project).await?;

    let projects = db.list_projects_by_workspace(workspace_id).await?;
    Ok(projects.first().map(|p| p.id).unwrap_or(0))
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
            tab.project_id,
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
    target_project_id: Option<i32>,
) -> Result<i32> {
    let all_projects = db.list_projects().await?;
    let mut all_tabs = Vec::new();
    for project in &all_projects {
        let tabs = db.list_tabs(project.id).await?;
        all_tabs.extend(tabs);
    }

    let tab = all_tabs
        .iter()
        .find(|t| t.name == *tab_name)
        .context(format!("tab '{}' not found", tab_name))?;

    let project_id = target_project_id.unwrap_or(tab.project_id);
    let panes = db.list_panes_by_tab(tab.id).await?;

    let new_tab = db
        .create_tab(
            project_id,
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

    if !addon_manager.has_pane_kind(&pane.kind) {
        return Err(anyhow::anyhow!("unknown pane kind '{}'", pane.kind));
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
    let all_projects = db.list_projects().await?;
    let mut all_panes = Vec::new();
    for project in &all_projects {
        let panes = db.list_panes(project.id).await?;
        all_panes.extend(panes);
    }

    let pane = all_panes
        .iter()
        .find(|p| p.name == *pane_name)
        .context(format!("pane '{}' not found", pane_name))?;

    if !addon_manager.has_pane_kind(&pane.kind) {
        return Err(anyhow::anyhow!("unknown pane kind '{}'", pane.kind));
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
