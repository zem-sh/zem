use anyhow::{Context, Result};
use std::path::{Path, PathBuf};

use crate::constant::paths::get_presets_dir;
use crate::db::Database;
use crate::types::preset::*;

pub async fn save_workspace_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    workspace_names: &[String],
) -> Result<PathBuf> {
    let mut preset = Preset::new_workspace(preset_name, preset_name);

    for workspace_name in workspace_names {
        let workspaces = db.list_workspaces().await?;
        let workspace = workspaces
            .iter()
            .find(|s| s.name == *workspace_name)
            .context(format!("workspace '{}' not found", workspace_name))?;

        let projects = db.list_projects().await?;
        let workspace_projects: Vec<_> = projects
            .iter()
            .filter(|p| p.workspace_id == workspace.id)
            .collect();

        let mut preset_projects = Vec::new();
        for project in &workspace_projects {
            preset_projects.push(build_preset_project(db, project).await?);
        }

        preset.workspaces.push(PresetWorkspace {
            name: workspace.name.clone(),
            projects: preset_projects,
        });
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn save_project_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    project_names: &[String],
) -> Result<PathBuf> {
    let mut preset = Preset::new_workspace(preset_name, preset_name);

    let all_projects = db.list_projects().await?;
    for project_name in project_names {
        let project = all_projects
            .iter()
            .find(|p| p.name == *project_name)
            .context(format!("project '{}' not found", project_name))?;
        preset
            .projects
            .push(build_preset_project(db, project).await?);
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn save_tab_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    tab_names: &[String],
) -> Result<PathBuf> {
    let mut preset = Preset::new_workspace(preset_name, preset_name);

    let all_projects = db.list_projects().await?;
    let mut all_tabs = Vec::new();
    for project in &all_projects {
        let tabs = db.list_tabs(project.id).await?;
        all_tabs.extend(tabs);
    }

    for tab_name in tab_names {
        let tab = all_tabs
            .iter()
            .find(|t| t.name == *tab_name)
            .context(format!("tab '{}' not found", tab_name))?;
        let panes = db.list_panes_by_tab(tab.id).await?;
        let mut preset_panes = Vec::new();
        for pane in &panes {
            preset_panes.push(build_preset_pane(db, pane).await?);
        }
        preset.tabs.push(PresetTab {
            name: tab.name.clone(),
            icon: tab.icon.clone(),
            position: tab.position,
            pinned: tab.pinned,
            panes: preset_panes,
        });
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn save_panes_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    pane_names: &[String],
) -> Result<PathBuf> {
    let mut preset = Preset::new_workspace(preset_name, preset_name);

    let all_projects = db.list_projects().await?;
    let mut all_panes = Vec::new();
    for project in &all_projects {
        let panes = db.list_panes(project.id).await?;
        all_panes.extend(panes);
    }

    for pane_name in pane_names {
        let pane = all_panes
            .iter()
            .find(|p| p.name == *pane_name)
            .context(format!("pane '{}' not found", pane_name))?;
        preset.panes.push(build_preset_pane(db, pane).await?);
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn build_preset_project(
    db: &Database,
    project: &crate::Project,
) -> Result<PresetProject> {
    let tabs = db.list_tabs(project.id).await?;
    let mut preset_tabs = Vec::new();
    for tab in &tabs {
        let panes = db.list_panes_by_tab(tab.id).await?;
        let mut preset_panes = Vec::new();
        for pane in &panes {
            preset_panes.push(build_preset_pane(db, pane).await?);
        }
        preset_tabs.push(PresetTab {
            name: tab.name.clone(),
            icon: tab.icon.clone(),
            position: tab.position,
            pinned: tab.pinned,
            panes: preset_panes,
        });
    }

    let environments = db.list_environments(project.id).await.unwrap_or_default();
    let mut preset_envs = Vec::new();
    for env in &environments {
        let vars = db
            .list_variables(project.id, &env.name)
            .await
            .unwrap_or_default();
        preset_envs.push(PresetEnvironment {
            name: env.name.clone(),
            variables: vars
                .iter()
                .map(|v| PresetVariable {
                    key: v.key.clone(),
                    value: v.value.clone(),
                })
                .collect(),
        });
    }

    let tasks = db.list_tasks(project.id).await.unwrap_or_default();
    let preset_tasks = tasks
        .iter()
        .map(|t| PresetTask {
            name: t.name.clone(),
            command: t.command.clone(),
            description: t.description.clone(),
            depends: serde_json::to_string(&t.depends).unwrap_or_default(),
        })
        .collect();

    Ok(PresetProject {
        name: project.name.clone(),
        cwd: project.cwd.clone(),
        icon: project.icon.clone(),
        position: project.position,
        pinned: project.pinned,
        tabs: preset_tabs,
        environments: preset_envs,
        tasks: preset_tasks,
    })
}

pub async fn build_preset_pane(db: &Database, pane: &crate::Pane) -> Result<PresetPane> {
    let extra_str = if pane.extra.is_null() || pane.extra == serde_json::json!({}) {
        None
    } else {
        Some(pane.extra.to_string())
    };
    // Snapshot the pane's full collection membership (default + rules + explicit)
    // so loading the preset into another workspace restores it.
    let collections = db.resolve_pane_collections_for_pane(pane).await?;
    Ok(PresetPane {
        kind: pane.kind.clone(),
        name: pane.name.clone(),
        icon: pane.icon.clone(),
        description: pane.description.clone(),
        cwd: pane.cwd.clone(),
        width: pane.width,
        height: pane.height,
        position: pane.position,
        column_idx: pane.column_idx,
        row_idx: pane.row_idx,
        extra: extra_str,
        collection: pane.collection.clone(),
        collections,
    })
}

fn write_preset(data_dir: &Path, name: &str, preset: &Preset) -> Result<PathBuf> {
    let presets_dir = get_presets_dir(data_dir);
    std::fs::create_dir_all(&presets_dir).context("failed to create presets directory")?;
    let path = presets_dir.join(format!("{}.toml", name));
    let content = toml::to_string_pretty(preset).context("failed to serialize preset")?;
    std::fs::write(&path, content).context("failed to write preset file")?;
    Ok(path)
}

pub fn list_presets(data_dir: &Path) -> Result<Vec<String>> {
    let presets_dir = get_presets_dir(data_dir);
    if !presets_dir.exists() {
        return Ok(Vec::new());
    }
    let mut names = Vec::new();
    for entry in std::fs::read_dir(&presets_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            if let Some(name) = path.file_stem().and_then(|s| s.to_str()) {
                names.push(name.to_string());
            }
        }
    }
    names.sort();
    Ok(names)
}

pub fn load_preset_file(data_dir: &Path, name: &str) -> Result<Preset> {
    let presets_dir = get_presets_dir(data_dir);
    let path = presets_dir.join(format!("{}.toml", name));
    read_preset_file(&path)
}

pub fn read_preset_file(path: &Path) -> Result<Preset> {
    let content = std::fs::read_to_string(path)
        .context(format!("failed to read preset file: {}", path.display()))?;
    let preset: Preset = toml::from_str(&content)
        .context(format!("failed to parse preset file: {}", path.display()))?;
    Ok(preset)
}

pub fn delete_preset(data_dir: &Path, name: &str) -> Result<()> {
    let presets_dir = get_presets_dir(data_dir);
    let path = presets_dir.join(format!("{}.toml", name));
    if path.exists() {
        std::fs::remove_file(&path)?;
    }
    Ok(())
}

pub async fn load_preset(db: &Database, preset: &Preset) -> Result<i32> {
    let workspaces = db.list_workspaces().await?;
    let owner_user_id = if let Some(s) = workspaces.first() {
        &s.owner_user_id
    } else {
        "default"
    };

    if let Some(preset_workspace) = preset.workspaces.first() {
        let workspace = db
            .create_workspace(&preset_workspace.name, owner_user_id, None)
            .await?;
        for preset_project in &preset_workspace.projects {
            create_project_from_preset(db, workspace.id, preset_project).await?;
        }
        return Ok(workspace.id);
    }

    if !preset.projects.is_empty() {
        let workspace = db
            .create_workspace(
                &format!("{} - imported", preset.preset.name),
                owner_user_id,
                None,
            )
            .await?;
        for preset_project in &preset.projects {
            create_project_from_preset(db, workspace.id, preset_project).await?;
        }
        return Ok(workspace.id);
    }

    let workspace = db
        .create_workspace(
            &format!("{} - imported", preset.preset.name),
            owner_user_id,
            None,
        )
        .await?;

    if !preset.tabs.is_empty() {
        let project = db
            .upsert_project(&crate::Project::new(
                format!("{} Project", preset.preset.name),
                workspace.id,
            ))
            .await?;
        for preset_tab in &preset.tabs {
            let tab = db
                .create_tab(project.id, &preset_tab.name, preset_tab.icon.as_deref())
                .await?;
            for preset_pane in &preset_tab.panes {
                create_pane_from_preset(db, tab.id, preset_pane).await?;
            }
        }
    } else if !preset.panes.is_empty() {
        let project = db
            .upsert_project(&crate::Project::new(
                format!("{} Project", preset.preset.name),
                workspace.id,
            ))
            .await?;
        let tab = db.create_tab(project.id, "Panes", None).await?;
        for preset_pane in &preset.panes {
            create_pane_from_preset(db, tab.id, preset_pane).await?;
        }
    }

    Ok(workspace.id)
}

pub async fn create_project_from_preset(
    db: &Database,
    workspace_id: i32,
    preset_project: &PresetProject,
) -> Result<()> {
    let mut project = crate::Project::new(preset_project.name.clone(), workspace_id);
    project.cwd = preset_project.cwd.clone();
    project.icon = preset_project.icon.clone();
    project.position = preset_project.position;
    project.pinned = preset_project.pinned;
    let project = db.upsert_project(&project).await?;

    for preset_tab in &preset_project.tabs {
        let tab = db
            .create_tab(project.id, &preset_tab.name, preset_tab.icon.as_deref())
            .await?;
        for preset_pane in &preset_tab.panes {
            create_pane_from_preset(db, tab.id, preset_pane).await?;
        }
    }

    for preset_env in &preset_project.environments {
        let env = db.create_environment(project.id, &preset_env.name).await?;
        for preset_var in &preset_env.variables {
            db.set_variable(project.id, &env.name, &preset_var.key, &preset_var.value)
                .await?;
        }
    }

    for preset_task in &preset_project.tasks {
        let depends: Vec<String> = serde_json::from_str(&preset_task.depends).unwrap_or_default();
        db.upsert_task(
            project.id,
            &preset_task.name,
            &preset_task.command,
            &preset_task.description,
            &depends,
            &Vec::new(),
        )
        .await?;
    }

    Ok(())
}

pub async fn create_pane_from_preset(
    db: &Database,
    tab_id: i32,
    preset_pane: &PresetPane,
) -> Result<()> {
    let extra = preset_pane
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));

    let pane = crate::Pane {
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
        position: preset_pane.position,
        column_idx: preset_pane.column_idx,
        row_idx: preset_pane.row_idx,
        extra,
        collection: preset_pane.collection.clone(),
        collections: Vec::new(),
        created_at: String::new(),
        updated_at: String::new(),
    };
    let created = db.upsert_pane(&pane).await?;
    // Restore the snapshot membership as explicit per-pane assignments so the
    // pane keeps its collections even if the destination workspace's rules
    // would not reproduce them.
    if !preset_pane.collections.is_empty() {
        db.set_pane_collections(created.id, &preset_pane.collections)
            .await?;
    }
    Ok(())
}
