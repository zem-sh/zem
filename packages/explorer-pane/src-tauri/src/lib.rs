mod file_ops;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read as _;
use std::sync::{Arc, Mutex as StdMutex};
use tauri::Manager;
use tokio::sync::Mutex;

// ── Types ────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum ConnectionConfig {
    #[serde(rename = "sftp")]
    Sftp {
        id: String,
        label: String,
        host: String,
        port: u16,
        user: String,
        key_path: Option<String>,
        password: Option<String>,
    },
    #[serde(rename = "s3")]
    S3 {
        id: String,
        label: String,
        bucket: String,
        region: String,
        endpoint: Option<String>,
        access_key: String,
        secret_key: String,
        force_path_style: bool,
    },
    #[serde(rename = "local")]
    Local {
        id: String,
        label: String,
        path: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedConnection {
    #[serde(flatten)]
    pub config: ConnectionConfig,
}

// ── Connection State ─────────────────────────────────────────────────────────

struct SftpConnection {
    #[allow(dead_code)]
    session: ssh2::Session,
    sftp: Arc<StdMutex<ssh2::Sftp>>,
}

enum ActiveConnection {
    Sftp(SftpConnection),
    S3(Box<s3::Bucket>),
}

struct ConnectionState {
    connections: HashMap<String, (ActiveConnection, ConnectionConfig)>,
}

type SharedState = Arc<Mutex<ConnectionState>>;

// ── SFTP helpers ─────────────────────────────────────────────────────────────

fn sftp_connect(
    host: &str,
    port: u16,
    user: &str,
    key_path: Option<&str>,
    password: Option<&str>,
) -> Result<(ssh2::Session, ssh2::Sftp), String> {
    let addr = format!("{}:{}", host, port);
    let tcp = std::net::TcpStream::connect(&addr)
        .map_err(|e| format!("TCP connect failed to {}: {}", addr, e))?;

    let mut session = ssh2::Session::new()
        .map_err(|e| format!("Failed to create SSH session: {e}"))?;

    session.set_tcp_stream(tcp);
    session.handshake()
        .map_err(|e| format!("SSH handshake failed: {e}"))?;

    session.set_timeout(10_000);

    if let Some(key) = key_path {
        session.userauth_pubkey_file(user, None, std::path::Path::new(key), None)
            .map_err(|e| format!("SSH key auth failed: {e}"))?;
    } else if let Some(pw) = password {
        session.userauth_password(user, pw)
            .map_err(|e| format!("SSH password auth failed: {e}"))?;
    } else {
        session.userauth_agent(user)
            .map_err(|e| format!("SSH agent auth failed: {e}"))?;
    }

    if !session.authenticated() {
        return Err("SSH authentication failed".to_string());
    }

    let sftp = session.sftp()
        .map_err(|e| format!("Failed to open SFTP session: {e}"))?;

    Ok((session, sftp))
}

fn sftp_list_dir(sftp: &ssh2::Sftp, path: &str) -> Result<Vec<RemoteFileEntry>, String> {
    let entries = sftp.readdir(std::path::Path::new(path))
        .map_err(|e| format!("Failed to list directory: {e}"))?;

    let mut result = Vec::new();
    for (dir_entry, metadata) in entries {
        let name = match dir_entry.file_name() {
            Some(name) => name.to_string_lossy().to_string(),
            None => continue,
        };
        if name == "." || name == ".." {
            continue;
        }

        let is_dir = metadata.is_dir();
        let size = metadata.size.unwrap_or(0);
        let modified = metadata.mtime.unwrap_or(0) as u64;

        let full_path = if path.ends_with('/') {
            format!("{}{}", path, name)
        } else {
            format!("{}/{}", path, name)
        };

        result.push(RemoteFileEntry {
            name,
            path: full_path,
            is_dir,
            size,
            modified,
        });
    }

    Ok(result)
}

fn sftp_read_file(sftp: &ssh2::Sftp, path: &str) -> Result<Vec<u8>, String> {
    let mut file = sftp.open(std::path::Path::new(path))
        .map_err(|e| format!("Failed to open file: {e}"))?;

    let mut data = Vec::new();
    file.read_to_end(&mut data)
        .map_err(|e| format!("Failed to read file: {e}"))?;

    Ok(data)
}

fn sftp_write_file(sftp: &ssh2::Sftp, path: &str, data: &[u8]) -> Result<(), String> {
    use std::io::Write;

    let mut file = sftp.create(std::path::Path::new(path))
        .map_err(|e| format!("Failed to create file: {e}"))?;

    file.write_all(data)
        .map_err(|e| format!("Failed to write file: {e}"))
}

fn sftp_delete(sftp: &ssh2::Sftp, path: &str) -> Result<(), String> {
    let metadata = sftp.stat(std::path::Path::new(path))
        .map_err(|e| format!("Failed to stat path: {e}"))?;

    if metadata.is_dir() {
        sftp.rmdir(std::path::Path::new(path))
            .map_err(|e| format!("Failed to remove directory: {e}"))
    } else {
        sftp.unlink(std::path::Path::new(path))
            .map_err(|e| format!("Failed to remove file: {e}"))
    }
}

fn sftp_rename(sftp: &ssh2::Sftp, old_path: &str, new_path: &str) -> Result<(), String> {
    sftp.rename(
        std::path::Path::new(old_path),
        std::path::Path::new(new_path),
        None,
    )
    .map_err(|e| format!("Failed to rename: {e}"))
}

fn sftp_mkdir(sftp: &ssh2::Sftp, path: &str) -> Result<(), String> {
    sftp.mkdir(std::path::Path::new(path), 0o755)
        .map_err(|e| format!("Failed to create directory: {e}"))
}

// ── S3 helpers ───────────────────────────────────────────────────────────────

fn s3_bucket_from_config(config: &ConnectionConfig) -> Result<Box<s3::Bucket>, String> {
    match config {
        ConnectionConfig::S3 {
            bucket,
            region,
            endpoint,
            access_key,
            secret_key,
            force_path_style,
            ..
        } => {
            let region = if let Some(ep) = endpoint {
                s3::Region::Custom {
                    region: region.clone(),
                    endpoint: ep.clone(),
                }
            } else {
                region.parse().map_err(|e| format!("Invalid region: {e}"))?
            };

            let creds = s3::creds::Credentials::new(
                Some(access_key),
                Some(secret_key),
                None,
                None,
                None,
            )
            .map_err(|e| format!("Invalid credentials: {e}"))?;

            let mut bucket = s3::Bucket::new(bucket, region, creds)
                .map_err(|e| format!("Failed to create bucket: {e}"))?;

            if *force_path_style {
                bucket = bucket.with_path_style();
            }

            Ok(bucket)
        }
        _ => Err("Not an S3 config".to_string()),
    }
}

async fn s3_list_dir(
    bucket: &s3::Bucket,
    prefix: &str,
) -> Result<Vec<RemoteFileEntry>, String> {
    let clean_prefix = if prefix.is_empty() {
        String::new()
    } else if prefix.ends_with('/') {
        prefix.to_string()
    } else {
        format!("{}/", prefix)
    };

    let results = bucket
        .list(clean_prefix.clone(), Some("/".to_string()))
        .await
        .map_err(|e| format!("S3 list failed: {e}"))?;

    let mut entries: Vec<RemoteFileEntry> = Vec::new();
    let mut seen_dirs: std::collections::HashSet<String> = std::collections::HashSet::new();

    for result in &results {
        for obj in &result.contents {
            let key = &obj.key;

            if key == &clean_prefix || key.is_empty() {
                continue;
            }

            let relative = key.strip_prefix(&clean_prefix).unwrap_or(key);

            if let Some(slash_pos) = relative.find('/') {
                let dir_name = &relative[..slash_pos];
                let dir_path = format!("{}{}", clean_prefix, dir_name);
                if seen_dirs.insert(dir_path.clone()) {
                    entries.push(RemoteFileEntry {
                        name: dir_name.to_string(),
                        path: dir_path,
                        is_dir: true,
                        size: 0,
                        modified: 0,
                    });
                }
            } else {
                let name = relative.to_string();
                let full_path = format!("{}{}", clean_prefix, name);
                entries.push(RemoteFileEntry {
                    name,
                    path: full_path,
                    is_dir: false,
                    size: obj.size,
                    modified: 0,
                });
            }
        }

        if let Some(prefixes) = &result.common_prefixes {
            for prefix_obj in prefixes {
                let pref = &prefix_obj.prefix;
                let relative = pref.strip_prefix(&clean_prefix).unwrap_or(pref);
                let dir_name = relative.trim_end_matches('/');
                if !dir_name.is_empty() {
                    let dir_path = format!("{}{}", clean_prefix, dir_name);
                    if seen_dirs.insert(dir_path.clone()) {
                        entries.push(RemoteFileEntry {
                            name: dir_name.to_string(),
                            path: dir_path,
                            is_dir: true,
                            size: 0,
                            modified: 0,
                        });
                    }
                }
            }
        }
    }

    Ok(entries)
}

async fn s3_read_file(bucket: &s3::Bucket, key: &str) -> Result<Vec<u8>, String> {
    let result = bucket
        .get_object(key)
        .await
        .map_err(|e| format!("S3 get failed: {e}"))?;

    Ok(result.to_vec())
}

async fn s3_write_file(
    bucket: &s3::Bucket,
    key: &str,
    data: Vec<u8>,
) -> Result<(), String> {
    bucket
        .put_object(key, &data)
        .await
        .map_err(|e| format!("S3 put failed: {e}"))?;

    Ok(())
}

async fn s3_delete(bucket: &s3::Bucket, key: &str) -> Result<(), String> {
    bucket
        .delete_object(key)
        .await
        .map_err(|e| format!("S3 delete failed: {e}"))?;

    Ok(())
}

async fn s3_rename(
    bucket: &s3::Bucket,
    old_key: &str,
    new_key: &str,
) -> Result<(), String> {
    let data = s3_read_file(bucket, old_key).await?;
    s3_write_file(bucket, new_key, data).await?;
    s3_delete(bucket, old_key).await?;
    Ok(())
}

async fn s3_mkdir(bucket: &s3::Bucket, prefix: &str) -> Result<(), String> {
    let dir_key = if prefix.ends_with('/') {
        prefix.to_string()
    } else {
        format!("{}/", prefix)
    };

    bucket
        .put_object(dir_key, b"")
        .await
        .map_err(|e| format!("S3 mkdir failed: {e}"))?;

    Ok(())
}

// ── Tauri Commands ───────────────────────────────────────────────────────────

#[tauri::command]
async fn remote_list_directory(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    path: String,
) -> Result<Vec<RemoteFileEntry>, String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                sftp_list_dir(&sftp, &path)
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))?
        }
        ActiveConnection::S3(bucket) => {
            s3_list_dir(bucket, &path).await
        }
    }
}

#[tauri::command]
async fn remote_read_file(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    path: String,
) -> Result<String, String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    let bytes = match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                sftp_read_file(&sftp, &path)
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))??
        }
        ActiveConnection::S3(bucket) => {
            s3_read_file(bucket, &path).await?
        }
    };

    String::from_utf8(bytes).map_err(|e| format!("Invalid UTF-8: {e}"))
}

#[tauri::command]
async fn remote_write_file(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    path: String,
    data: String,
) -> Result<(), String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            let data = data.into_bytes();
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                sftp_write_file(&sftp, &path, &data)
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))?
        }
        ActiveConnection::S3(bucket) => {
            let data = data.into_bytes();
            s3_write_file(bucket, &path, data).await
        }
    }
}

#[tauri::command]
async fn remote_delete_entry(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    path: String,
) -> Result<(), String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                sftp_delete(&sftp, &path)
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))?
        }
        ActiveConnection::S3(bucket) => {
            s3_delete(bucket, &path).await
        }
    }
}

#[tauri::command]
async fn remote_rename_entry(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                sftp_rename(&sftp, &old_path, &new_path)
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))?
        }
        ActiveConnection::S3(bucket) => {
            s3_rename(bucket, &old_path, &new_path).await
        }
    }
}

#[tauri::command]
async fn remote_create_entry(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                if is_dir {
                    sftp_mkdir(&sftp, &path)
                } else {
                    sftp_write_file(&sftp, &path, b"")
                }
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))?
        }
        ActiveConnection::S3(bucket) => {
            if is_dir {
                s3_mkdir(bucket, &path).await
            } else {
                s3_write_file(bucket, &path, vec![]).await
            }
        }
    }
}

#[tauri::command]
async fn connect_sftp(
    state: tauri::State<'_, SharedState>,
    config: ConnectionConfig,
) -> Result<String, String> {
    let id = match &config {
        ConnectionConfig::Sftp { id, .. } => id.clone(),
        _ => return Err("Invalid config type".to_string()),
    };

    let (host, port, user, key_path, password) = match &config {
        ConnectionConfig::Sftp {
            host,
            port,
            user,
            key_path,
            password,
            ..
        } => (
            host.clone(),
            *port,
            user.clone(),
            key_path.clone(),
            password.clone(),
        ),
        _ => unreachable!(),
    };

    let (session, sftp) = tokio::task::spawn_blocking(move || {
        sftp_connect(&host, port, &user, key_path.as_deref(), password.as_deref())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))??;

    let conn = ActiveConnection::Sftp(SftpConnection {
        session,
        sftp: Arc::new(StdMutex::new(sftp)),
    });

    let mut guard = state.lock().await;
    guard.connections.insert(id.clone(), (conn, config));

    Ok(id)
}

#[tauri::command]
async fn remote_exec(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
    command: String,
) -> Result<String, String> {
    let mut guard = state.lock().await;
    let (conn, _config) = guard
        .connections
        .get_mut(&connection_id)
        .ok_or_else(|| "Connection not found".to_string())?;

    match conn {
        ActiveConnection::Sftp(sftp_conn) => {
            let sftp = Arc::clone(&sftp_conn.sftp);
            drop(guard);
            tokio::task::spawn_blocking(move || {
                let sftp = sftp.lock().map_err(|e| format!("Lock error: {e}"))?;
                let resolved = sftp.realpath(std::path::Path::new("."))
                    .map_err(|e| format!("realpath failed: {e}"))?;
                Ok(resolved.to_string_lossy().to_string())
            })
            .await
            .map_err(|e| format!("Task failed: {e}"))?
        }
        ActiveConnection::S3(_) => {
            Err("exec not supported for S3".to_string())
        }
    }
}

#[tauri::command]
async fn connect_s3(
    state: tauri::State<'_, SharedState>,
    config: ConnectionConfig,
) -> Result<String, String> {
    let id = match &config {
        ConnectionConfig::S3 { id, .. } => id.clone(),
        _ => return Err("Invalid config type".to_string()),
    };

    let bucket = s3_bucket_from_config(&config)?;

    // Test the connection
    bucket
        .list(String::new(), Some("/".to_string()))
        .await
        .map_err(|e| format!("S3 connection test failed: {e}"))?;

    let conn = ActiveConnection::S3(bucket);

    let mut guard = state.lock().await;
    guard.connections.insert(id.clone(), (conn, config));

    Ok(id)
}

#[tauri::command]
async fn disconnect_remote(
    state: tauri::State<'_, SharedState>,
    connection_id: String,
) -> Result<(), String> {
    let mut guard = state.lock().await;
    guard.connections.remove(&connection_id);
    Ok(())
}

#[tauri::command]
async fn list_remote_connections(
    state: tauri::State<'_, SharedState>,
) -> Result<Vec<ConnectionConfig>, String> {
    let guard = state.lock().await;
    Ok(guard
        .connections
        .values()
        .map(|(_, config)| config.clone())
        .collect())
}

// ── Saved connections (persistent) ───────────────────────────────────────────

struct DataDir(std::path::PathBuf);

fn saved_connections_path(dir: &DataDir) -> std::path::PathBuf {
    dir.0.join("remote-connections.json")
}

#[tauri::command]
async fn save_remote_connections(
    dir: tauri::State<'_, DataDir>,
    connections: Vec<SavedConnection>,
) -> Result<(), String> {
    let path = saved_connections_path(&dir);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&connections).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_remote_connections(
    dir: tauri::State<'_, DataDir>,
) -> Result<Vec<SavedConnection>, String> {
    let path = saved_connections_path(&dir);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&data).map_err(|e| e.to_string())
}

// ── Plugin entry point ───────────────────────────────────────────────────────

pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("explorer-pane")
        .invoke_handler(tauri::generate_handler![
            remote_list_directory,
            remote_read_file,
            remote_write_file,
            remote_delete_entry,
            remote_rename_entry,
            remote_create_entry,
            remote_exec,
            connect_sftp,
            connect_s3,
            disconnect_remote,
            list_remote_connections,
            save_remote_connections,
            load_remote_connections,
            file_ops::copy_files_to_directory,
        ])
        .setup(|app, _config| {
            let state = Arc::new(Mutex::new(ConnectionState {
                connections: HashMap::new(),
            }));
            app.manage(state);

            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            app.manage(DataDir(data_dir));

            Ok(())
        })
        .build()
}
