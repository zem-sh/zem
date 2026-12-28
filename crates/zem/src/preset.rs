use anyhow::{Context, Result};
use std::path::{Path, PathBuf};

use crate::addon_manager::AddonManager;
use crate::constant::paths::get_presets_dir;
use crate::db::Database;
use crate::types::preset::*;

pub async fn save_session_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    session_ids: &[i32],
) -> Result<PathBuf> {
    let mut preset = Preset::new(preset_name, preset_name);

    for session_id in session_ids {
        let session = db
            .get_session(*session_id)
            .await?
            .context(format!("session '{}' not found", session_id))?;
        preset
            .sessions
            .push(build_preset_session(db, &session).await?);
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn save_tab_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    tab_ids: &[i32],
) -> Result<PathBuf> {
    let mut preset = Preset::new(preset_name, preset_name);

    for tab_id in tab_ids {
        let tab = db
            .get_tab(*tab_id)
            .await?
            .context(format!("tab '{}' not found", tab_id))?;
        let panes = db.list_panes_by_tab(tab.id).await?;
        let mut preset_panes = Vec::new();
        for pane in &panes {
            preset_panes.push(build_preset_pane(db, pane).await?);
        }
        preset.tabs.push(PresetTab {
            name: tab.name.clone(),
            icon: tab.icon.clone(),
            cwd: tab.cwd.clone(),
            position: tab.position,
            pinned: tab.pinned,
            layout_type: tab.layout_type.clone(),
            layout_document: tab.layout_document.clone(),
            layout_stash: db
                .get_layout_stash(tab.id)
                .await
                .unwrap_or_else(|_| serde_json::json!({})),
            panes: preset_panes,
        });
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn save_panes_preset(
    db: &Database,
    data_dir: &Path,
    preset_name: &str,
    pane_ids: &[i32],
) -> Result<PathBuf> {
    let mut preset = Preset::new(preset_name, preset_name);

    for pane_id in pane_ids {
        let pane = db
            .get_pane(*pane_id)
            .await?
            .context(format!("pane '{}' not found", pane_id))?;
        preset.panes.push(build_preset_pane(db, &pane).await?);
    }

    write_preset(data_dir, preset_name, &preset)
}

pub async fn build_preset_session(
    db: &Database,
    session: &crate::Session,
) -> Result<PresetSession> {
    let tabs = db.list_tabs(session.id).await?;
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
            cwd: tab.cwd.clone(),
            position: tab.position,
            pinned: tab.pinned,
            layout_type: tab.layout_type.clone(),
            layout_document: tab.layout_document.clone(),
            layout_stash: db
                .get_layout_stash(tab.id)
                .await
                .unwrap_or_else(|_| serde_json::json!({})),
            panes: preset_panes,
        });
    }

    let environments = db.list_environments(session.id).await.unwrap_or_default();
    let mut preset_envs = Vec::new();
    for env in &environments {
        let vars = db
            .list_variables(session.id, Some(env.name.as_str()))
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

    let tasks = db.list_tasks(session.id).await.unwrap_or_default();
    let preset_tasks = tasks
        .iter()
        .map(|t| PresetTask {
            name: t.name.clone(),
            script: t.script.clone(),
            description: t.description.clone(),
            depends: serde_json::to_string(&t.depends).unwrap_or_default(),
        })
        .collect();

    Ok(PresetSession {
        name: session.name.clone(),
        cwd: session.cwd.clone(),
        icon: session.icon.clone(),
        color: session.color.clone(),
        position: session.position,
        pinned: session.pinned,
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
        id: pane.id,
        kind: pane.kind.clone(),
        name: pane.name.clone(),
        icon: pane.icon.clone(),
        description: pane.description.clone(),
        cwd: pane.cwd.clone(),
        extra: extra_str,
        collection: pane.collection.clone(),
        collections,
        layout_state: pane.layout_state.clone(),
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

pub fn validate_preset_panes(addon_manager: &AddonManager, preset: &Preset) -> Result<()> {
    let mut is_registered = |pane_id: &str| addon_manager.has_pane_id(pane_id);
    let validate = |pane: &PresetPane, is_registered: &mut dyn FnMut(&str) -> bool| {
        if is_registered(&pane.kind) {
            Ok(())
        } else {
            Err(anyhow::anyhow!("unknown pane kind '{}'", pane.kind))
        }
    };

    for session in &preset.sessions {
        for tab in &session.tabs {
            for pane in &tab.panes {
                validate(pane, &mut is_registered)?;
            }
        }
    }
    for tab in &preset.tabs {
        for pane in &tab.panes {
            validate(pane, &mut is_registered)?;
        }
    }
    for pane in &preset.panes {
        validate(pane, &mut is_registered)?;
    }
    Ok(())
}

pub async fn load_preset(
    db: &Database,
    addon_manager: &AddonManager,
    preset: &Preset,
) -> Result<i32> {
    validate_preset_panes(addon_manager, preset)?;

    let mut first_session_id = None;

    if !preset.sessions.is_empty() {
        for preset_session in &preset.sessions {
            let session = create_session_from_preset(db, addon_manager, preset_session).await?;
            first_session_id.get_or_insert(session.id);
        }
        return Ok(first_session_id.unwrap_or(0));
    }

    let session = db
        .upsert_session(&crate::Session::new(format!(
            "{} Session",
            preset.preset.name
        )))
        .await?;
    first_session_id.get_or_insert(session.id);

    if !preset.tabs.is_empty() {
        for preset_tab in &preset.tabs {
            let tab = db
                .create_tab(session.id, &preset_tab.name, preset_tab.icon.as_deref())
                .await?;
            restore_tab_layout(db, addon_manager, tab.id, preset_tab).await?;
        }
    } else if !preset.panes.is_empty() {
        let tab = db.create_tab(session.id, "Panes", None).await?;
        restore_tab_layout(
            db,
            addon_manager,
            tab.id,
            &PresetTab {
                name: "Panes".into(),
                icon: None,
                cwd: None,
                position: 0,
                pinned: false,
                layout_type: crate::layout::LAYOUT_TYPE_TILING.into(),
                layout_document: serde_json::json!({}),
                layout_stash: serde_json::json!({}),
                panes: preset.panes.clone(),
            },
        )
        .await?;
    }

    Ok(first_session_id.unwrap_or(0))
}

pub async fn create_session_from_preset(
    db: &Database,
    addon_manager: &AddonManager,
    preset_session: &PresetSession,
) -> Result<crate::Session> {
    let mut session = crate::Session::new(preset_session.name.clone());
    session.cwd = preset_session.cwd.clone();
    session.icon = preset_session.icon.clone();
    session.color = preset_session.color.clone();
    session.position = preset_session.position;
    session.pinned = preset_session.pinned;
    let session = db.upsert_session(&session).await?;

    for preset_tab in &preset_session.tabs {
        let tab = db
            .create_tab(session.id, &preset_tab.name, preset_tab.icon.as_deref())
            .await?;
        restore_tab_layout(db, addon_manager, tab.id, preset_tab).await?;
    }

    for preset_env in &preset_session.environments {
        let env = db.create_environment(session.id, &preset_env.name).await?;
        for preset_var in &preset_env.variables {
            db.set_variable(session.id, &env.name, &preset_var.key, &preset_var.value)
                .await?;
        }
    }

    for preset_task in &preset_session.tasks {
        let depends: Vec<String> = serde_json::from_str(&preset_task.depends).unwrap_or_default();
        db.upsert_task(
            session.id,
            &preset_task.name,
            &preset_task.script,
            &preset_task.description,
            &depends,
            &Vec::new(),
            &crate::TaskSchedule::Manual,
            "",
            &crate::TaskExecutor::Script,
        )
        .await?;
    }

    Ok(session)
}

pub async fn create_pane_from_preset(
    db: &Database,
    addon_manager: &AddonManager,
    tab_id: i32,
    preset_pane: &PresetPane,
) -> Result<crate::Pane> {
    if !addon_manager.has_pane_id(&preset_pane.kind) {
        return Err(anyhow::anyhow!("unknown pane id '{}'", preset_pane.kind));
    }
    let extra = preset_pane
        .extra
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));

    let mut pane = crate::Pane::new(tab_id, preset_pane.kind.clone(), preset_pane.name.clone());
    pane.icon = preset_pane.icon.clone();
    pane.description = preset_pane.description.clone();
    pane.cwd = preset_pane.cwd.clone();
    pane.extra = extra;
    pane.layout_state = if preset_pane.layout_state.is_null() {
        serde_json::json!({})
    } else {
        preset_pane.layout_state.clone()
    };
    pane.collection = preset_pane.collection.clone();
    let created = db.upsert_pane(&pane).await?;
    // Restore the snapshot membership as explicit per-pane assignments so the
    // pane keeps its collections even if the destination workspace's rules
    // would not reproduce them.
    if !preset_pane.collections.is_empty() {
        db.set_pane_collections(created.id, &preset_pane.collections)
            .await?;
    }
    Ok(created)
}

/// Recreate a tab's panes and restore its engine document with remapped ids.
pub async fn restore_tab_layout(
    db: &Database,
    addon_manager: &AddonManager,
    tab_id: i32,
    preset_tab: &PresetTab,
) -> Result<()> {
    db.set_tab_cwd(tab_id, preset_tab.cwd.as_deref()).await?;
    let mut id_map = std::collections::HashMap::new();
    let mut new_ids = Vec::new();
    for preset_pane in &preset_tab.panes {
        let created = create_pane_from_preset(db, addon_manager, tab_id, preset_pane).await?;
        if preset_pane.id != 0 {
            id_map.insert(preset_pane.id, created.id);
        }
        new_ids.push(created.id);
    }

    db.set_tab_layout_type(tab_id, &preset_tab.layout_type)
        .await?;
    let document = if preset_tab.layout_document.is_null()
        || preset_tab
            .layout_document
            .as_object()
            .is_some_and(|o| o.is_empty())
    {
        crate::layout::host::init_engine(Some(addon_manager), &preset_tab.layout_type, &new_ids)
            .await
            .map_err(|e| anyhow::anyhow!(e.0))?
    } else {
        crate::layout::remap_pane_ids(&preset_tab.layout_document, &id_map)
    };
    db.save_layout_document(tab_id, &document, false).await?;
    let stash = remap_layout_stash(&preset_tab.layout_stash, &id_map);
    db.save_layout_stash(tab_id, &stash).await?;
    Ok(())
}

fn remap_layout_stash(
    stash: &serde_json::Value,
    id_map: &std::collections::HashMap<i32, i32>,
) -> serde_json::Value {
    let Some(map) = stash.as_object() else {
        return serde_json::json!({});
    };
    let mut next = serde_json::Map::new();
    for (layout_type, document) in map {
        next.insert(
            layout_type.clone(),
            crate::layout::remap_pane_ids(document, id_map),
        );
    }
    serde_json::Value::Object(next)
}
