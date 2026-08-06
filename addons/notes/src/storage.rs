use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use zem_addon_sdk::AddonContext;

const DATA_KEY: &str = "notes";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteSummary {
    pub id: String,
    pub name: String,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DbNote {
    id: String,
    name: String,
    content: String,
    updated_at: i64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct DbStore {
    workspaces: HashMap<String, Vec<DbNote>>,
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn workspace_key(payload: &Value) -> String {
    payload
        .get("workspace_id")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        .to_string()
}

async fn load_db(ctx: &AddonContext) -> Result<DbStore, String> {
    let data = ctx
        .get_global_data(DATA_KEY)
        .await
        .map_err(|e| e.to_string())?;
    if data.is_empty() {
        return Ok(DbStore::default());
    }
    serde_json::from_slice(&data).map_err(|e| format!("invalid notes database: {e}"))
}

async fn persist_db(ctx: &AddonContext, store: &DbStore) -> Result<(), String> {
    let data = serde_json::to_vec(store).map_err(|e| e.to_string())?;
    ctx.set_global_data(DATA_KEY, &data)
        .await
        .map_err(|e| e.to_string())
}

pub async fn list_db(ctx: &AddonContext, payload: &Value) -> Result<Vec<NoteSummary>, String> {
    let store = load_db(ctx).await?;
    Ok(store
        .workspaces
        .get(&workspace_key(payload))
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|note| NoteSummary {
            id: note.id,
            name: note.name,
            updated_at: note.updated_at,
            path: None,
        })
        .collect())
}

pub async fn read_db(ctx: &AddonContext, payload: &Value) -> Result<Value, String> {
    let store = load_db(ctx).await?;
    let id = payload.get("id").and_then(Value::as_str).unwrap_or("");
    let note = store
        .workspaces
        .get(&workspace_key(payload))
        .and_then(|notes| notes.iter().find(|note| note.id == id))
        .ok_or_else(|| format!("note not found: {id}"))?;
    Ok(serde_json::json!({
        "id": note.id,
        "name": note.name,
        "content": note.content,
        "updated_at": note.updated_at,
    }))
}

pub async fn save_db(ctx: &AddonContext, payload: &Value) -> Result<Value, String> {
    let id = payload
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let name = payload
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let content = payload.get("content").and_then(Value::as_str).unwrap_or("");
    if id.is_empty() || name.is_empty() {
        return Err("id and name are required".to_string());
    }

    let mut store = load_db(ctx).await?;
    let notes = store.workspaces.entry(workspace_key(payload)).or_default();
    let updated_at = now();
    if let Some(note) = notes.iter_mut().find(|note| note.id == id) {
        note.name = name.to_string();
        note.content = content.to_string();
        note.updated_at = updated_at;
    } else {
        notes.push(DbNote {
            id: id.to_string(),
            name: name.to_string(),
            content: content.to_string(),
            updated_at,
        });
    }
    persist_db(ctx, &store).await?;
    Ok(serde_json::json!({ "id": id, "name": name, "updated_at": updated_at }))
}

fn user_path(payload: &Value, directory: &str, path: Option<&str>) -> PathBuf {
    let candidate = path.filter(|path| !path.trim().is_empty()).unwrap_or("");
    if candidate.is_empty() {
        let name = payload
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Untitled");
        let filename = if name.ends_with(".md") {
            name.to_string()
        } else {
            format!("{name}.md")
        };
        Path::new(directory).join(filename)
    } else {
        let candidate_path = PathBuf::from(candidate);
        if candidate_path.is_absolute() {
            candidate_path
        } else {
            Path::new(directory).join(candidate_path)
        }
    }
}

fn ensure_inside_directory(directory: &str, path: &Path) -> Result<(), String> {
    let root = std::fs::canonicalize(directory).map_err(|e| format!("invalid notes directory {}: {e}", directory))?;
    let parent = path.parent().unwrap_or(path);
    let resolved_parent = std::fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    if !resolved_parent.starts_with(&root) {
        return Err("note path must remain inside the selected directory".to_string());
    }
    Ok(())
}

fn ensure_markdown(path: &Path) -> Result<(), String> {
    if path.extension().and_then(|v| v.to_str()) != Some("md") {
        return Err("notes must be Markdown files ending in .md".to_string());
    }
    Ok(())
}

async fn validate(ctx: &AddonContext, payload: &Value, path: &Path) -> Result<(), String> {
    let user_uuid = payload
        .get("user_uuid")
        .and_then(Value::as_str)
        .unwrap_or("");
    ctx.validate_path_access(&path.to_string_lossy(), user_uuid)
        .await
        .map_err(|e| e.to_string())
}

pub async fn list_disk(
    ctx: &AddonContext,
    payload: &Value,
    directory: &str,
) -> Result<Vec<NoteSummary>, String> {
    let dir = Path::new(directory);
    validate(ctx, payload, dir).await?;
    let mut notes = Vec::new();
    let entries = std::fs::read_dir(dir)
        .map_err(|e| format!("cannot read directory {}: {e}", dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|v| v.to_str()) != Some("md") {
            continue;
        }
        let metadata = entry.metadata().map_err(|e| e.to_string())?;
        notes.push(NoteSummary {
            id: path.to_string_lossy().to_string(),
            name: path
                .file_stem()
                .and_then(|v| v.to_str())
                .unwrap_or("Untitled")
                .to_string(),
            updated_at: metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0),
            path: Some(path.to_string_lossy().to_string()),
        });
    }
    notes.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(notes)
}

pub async fn read_disk(
    ctx: &AddonContext,
    payload: &Value,
    directory: &str,
) -> Result<Value, String> {
    let path = user_path(
        payload,
        directory,
        payload.get("path").and_then(Value::as_str),
    );
    ensure_markdown(&path)?;
    ensure_inside_directory(directory, &path)?;
    validate(ctx, payload, &path).await?;
    let content = std::fs::read_to_string(&path)
        .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    Ok(serde_json::json!({
        "id": path.to_string_lossy(),
        "name": path.file_stem().and_then(|v| v.to_str()).unwrap_or("Untitled"),
        "content": content,
        "updated_at": now(),
        "path": path.to_string_lossy(),
    }))
}

pub async fn save_disk(
    ctx: &AddonContext,
    payload: &Value,
    directory: &str,
) -> Result<Value, String> {
    let path = user_path(
        payload,
        directory,
        payload.get("path").and_then(Value::as_str),
    );
    ensure_markdown(&path)?;
    ensure_inside_directory(directory, &path)?;
    validate(ctx, payload, &path).await?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    let content = payload.get("content").and_then(Value::as_str).unwrap_or("");
    std::fs::write(&path, content).map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    Ok(
        serde_json::json!({ "id": path.to_string_lossy(), "name": path.file_stem().and_then(|v| v.to_str()).unwrap_or("Untitled"), "updated_at": now(), "path": path.to_string_lossy() }),
    )
}

pub fn directory(payload: &Value, cwd: &str) -> String {
    payload
        .get("directory")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(cwd)
        .to_string()
}
