use std::path::Path;

use serde_json::json;
use zem_addon_sdk::{init, Addon, Command};

mod local;
mod s3;
mod sftp;
mod types;

use crate::local::{list_dir_contents, search_dirs_impl, SearchDirHit};
use crate::s3::{
    s3_create_directory, s3_delete_entry, s3_list_directory, s3_read_file, s3_rename_entry,
    s3_write_file,
};
use crate::sftp::{
    sftp_create_directory, sftp_delete_entry, sftp_list_directory, sftp_read_file, sftp_rename_entry,
    sftp_write_file,
};
use crate::types::{parse_params, S3Config, SftpConfig};

fn route_connection(params: &serde_json::Value) -> Result<Option<serde_json::Value>, String> {
    Ok(params.get("connection").map(|c| c.clone()))
}

async fn route_list_directory(params: &serde_json::Value) -> Result<Vec<crate::types::DirEntry>, String> {
    let path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
    if path.is_empty() {
        return Err("path is required".to_string());
    }

    let show_hidden = params
        .get("show_hidden")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    match route_connection(params)? {
        Some(conn) => match conn.get("type").and_then(|v| v.as_str()) {
            Some("s3") => {
                let config: S3Config =
                    serde_json::from_value(conn).map_err(|e| format!("s3 config error: {}", e))?;
                s3_list_directory(&config, path).await
            }
            Some("sftp") => {
                let config: SftpConfig =
                    serde_json::from_value(conn).map_err(|e| format!("sftp config error: {}", e))?;
                sftp_list_directory(&config, path).await
            }
            _ => list_dir_contents(Path::new(path), show_hidden),
        },
        None => list_dir_contents(Path::new(path), show_hidden),
    }
}

async fn route_read_file(params: &serde_json::Value) -> Result<String, String> {
    let path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
    if path.is_empty() {
        return Err("path is required".to_string());
    }

    match route_connection(params)? {
        Some(conn) => match conn.get("type").and_then(|v| v.as_str()) {
            Some("s3") => {
                let config: S3Config =
                    serde_json::from_value(conn).map_err(|e| format!("s3 config error: {}", e))?;
                s3_read_file(&config, path).await
            }
            Some("sftp") => {
                let config: SftpConfig =
                    serde_json::from_value(conn).map_err(|e| format!("sftp config error: {}", e))?;
                sftp_read_file(&config, path).await
            }
            _ => {
                let p = Path::new(path);
                if !p.is_file() {
                    return Err(format!("not a file: {}", path));
                }
                std::fs::read_to_string(p).map_err(|e| e.to_string())
            }
        },
        None => {
            let p = Path::new(path);
            if !p.is_file() {
                return Err(format!("not a file: {}", path));
            }
            std::fs::read_to_string(p).map_err(|e| e.to_string())
        }
    }
}

async fn route_write_file(params: &serde_json::Value) -> Result<(), String> {
    let path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
    let content = params
        .get("content")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    if path.is_empty() {
        return Err("path is required".to_string());
    }

    match route_connection(params)? {
        Some(conn) => match conn.get("type").and_then(|v| v.as_str()) {
            Some("s3") => {
                let config: S3Config =
                    serde_json::from_value(conn).map_err(|e| format!("s3 config error: {}", e))?;
                s3_write_file(&config, path, content).await
            }
            Some("sftp") => {
                let config: SftpConfig =
                    serde_json::from_value(conn).map_err(|e| format!("sftp config error: {}", e))?;
                sftp_write_file(&config, path, content).await
            }
            _ => {
                let p = Path::new(path);
                if let Some(parent) = p.parent() {
                    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                std::fs::write(p, content).map_err(|e| e.to_string())
            }
        },
        None => {
            let p = Path::new(path);
            if let Some(parent) = p.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(p, content).map_err(|e| e.to_string())
        }
    }
}

async fn route_delete_entry(params: &serde_json::Value) -> Result<(), String> {
    let path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
    if path.is_empty() {
        return Err("path is required".to_string());
    }

    match route_connection(params)? {
        Some(conn) => match conn.get("type").and_then(|v| v.as_str()) {
            Some("s3") => {
                let config: S3Config =
                    serde_json::from_value(conn).map_err(|e| format!("s3 config error: {}", e))?;
                s3_delete_entry(&config, path).await
            }
            Some("sftp") => {
                let config: SftpConfig =
                    serde_json::from_value(conn).map_err(|e| format!("sftp config error: {}", e))?;
                sftp_delete_entry(&config, path).await
            }
            _ => {
                let p = Path::new(path);
                if !p.exists() {
                    return Err(format!("path not found: {}", path));
                }
                if p.is_dir() {
                    std::fs::remove_dir_all(p).map_err(|e| e.to_string())?;
                } else {
                    std::fs::remove_file(p).map_err(|e| e.to_string())?;
                }
                Ok(())
            }
        },
        None => {
            let p = Path::new(path);
            if !p.exists() {
                return Err(format!("path not found: {}", path));
            }
            if p.is_dir() {
                std::fs::remove_dir_all(p).map_err(|e| e.to_string())?;
            } else {
                std::fs::remove_file(p).map_err(|e| e.to_string())?;
            }
            Ok(())
        }
    }
}

async fn route_rename_entry(params: &serde_json::Value) -> Result<(), String> {
    let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
    let to = params.get("to").and_then(|v| v.as_str()).unwrap_or("");

    if from.is_empty() || to.is_empty() {
        return Err("from and to are required".to_string());
    }

    match route_connection(params)? {
        Some(conn) => match conn.get("type").and_then(|v| v.as_str()) {
            Some("s3") => {
                let config: S3Config =
                    serde_json::from_value(conn).map_err(|e| format!("s3 config error: {}", e))?;
                s3_rename_entry(&config, from, to).await
            }
            Some("sftp") => {
                let config: SftpConfig =
                    serde_json::from_value(conn).map_err(|e| format!("sftp config error: {}", e))?;
                sftp_rename_entry(&config, from, to).await
            }
            _ => {
                let from_path = Path::new(from);
                if !from_path.exists() {
                    return Err(format!("source path not found: {}", from));
                }
                let to_path = Path::new(to);
                if let Some(parent) = to_path.parent() {
                    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                std::fs::rename(from_path, to_path).map_err(|e| e.to_string())
            }
        },
        None => {
            let from_path = Path::new(from);
            if !from_path.exists() {
                return Err(format!("source path not found: {}", from));
            }
            let to_path = Path::new(to);
            if let Some(parent) = to_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::rename(from_path, to_path).map_err(|e| e.to_string())
        }
    }
}

async fn route_create_directory(params: &serde_json::Value) -> Result<(), String> {
    let path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
    if path.is_empty() {
        return Err("path is required".to_string());
    }

    match route_connection(params)? {
        Some(conn) => match conn.get("type").and_then(|v| v.as_str()) {
            Some("s3") => {
                let config: S3Config =
                    serde_json::from_value(conn).map_err(|e| format!("s3 config error: {}", e))?;
                s3_create_directory(&config, path).await
            }
            Some("sftp") => {
                let config: SftpConfig =
                    serde_json::from_value(conn).map_err(|e| format!("sftp config error: {}", e))?;
                sftp_create_directory(&config, path).await
            }
            _ => std::fs::create_dir_all(Path::new(path)).map_err(|e| e.to_string()),
        },
        None => std::fs::create_dir_all(Path::new(path)).map_err(|e| e.to_string()),
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.explorer")
        .name("explorer")
        .version("1.0.0")
        .description("File explorer pane")
        .author("zem")
        .pane(
            zem_addon_sdk::Pane::new("explorer")
                .collection("Explorer")
                .command(Command::query("list_directory", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
                        let entries = route_list_directory(&p).await?;
                        Ok(json!({ "items": entries }))
                    }
                }))
                .command(Command::query("read_file", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
                        let content = route_read_file(&p).await?;
                        let size = content.len() as u64;
                        Ok(json!({ "content": content, "size": size }))
                    }
                }))
                .command(Command::mutation("write_file", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
                        route_write_file(&p).await?;
                        Ok(json!({ "success": true }))
                    }
                }))
                .command(Command::mutation("create_directory", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
                        route_create_directory(&p).await?;
                        Ok(json!({ "success": true }))
                    }
                }))
                .command(Command::mutation("delete_entry", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
                        route_delete_entry(&p).await?;
                        Ok(json!({ "success": true }))
                    }
                }))
                .command(Command::mutation("rename_entry", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let from = p.get("from").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(from, user_uuid).await.map_err(|e| e.to_string())?;
                        let to = p.get("to").and_then(|v| v.as_str()).unwrap_or("");
                        ctx.validate_path_access(to, user_uuid).await.map_err(|e| e.to_string())?;
                        route_rename_entry(&p).await?;
                        Ok(json!({ "success": true }))
                    }
                }))
                .command(Command::query("search_dirs", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let query = p.get("query").and_then(|v| v.as_str()).unwrap_or("");
                        let limit = p.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");

                        let home = dirs::home_dir().unwrap_or_else(|| std::path::PathBuf::from("/"));
                        ctx.validate_path_access(home.to_str().unwrap_or("/"), user_uuid).await.map_err(|e| e.to_string())?;

                        let hits: Vec<SearchDirHit> = search_dirs_impl(&home, query, limit)?;
                        Ok(json!({ "items": hits }))
                    }
                }))
                .command(Command::query("get_home_dir", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");

                        let home = dirs::home_dir().unwrap_or_else(|| std::path::PathBuf::from("/"));
                        let home_str = home.to_string_lossy().to_string();
                        ctx.validate_path_access(&home_str, user_uuid).await.map_err(|e| e.to_string())?;

                        Ok(json!({ "path": home_str }))
                    }
                }))
                .command(Command::query("get_saved_connections", move |params, ctx| {
                    let _params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let data = ctx.get_global_data("connections").await.map_err(|e| e.to_string())?;
                        if data.is_empty() {
                            return Ok(json!({ "connections": [] }));
                        }
                        let connections: serde_json::Value = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
                        Ok(json!({ "connections": connections }))
                    }
                }))
                .command(Command::mutation("save_connections", move |params, ctx| {
                    let params_str = params.map(|s| s.to_owned());
                    let ctx = ctx.clone();
                    async move {
                        let p = parse_params(params_str.as_deref())?;
                        let connections = p.get("connections").ok_or("connections is required")?;
                        let data = serde_json::to_vec(connections).map_err(|e| e.to_string())?;
                        ctx.set_global_data("connections", &data).await.map_err(|e| e.to_string())?;
                        Ok(json!({ "success": true }))
                    }
                })),
        );

    init(addon).await
}
