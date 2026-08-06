use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use std::sync::Arc;
use std::sync::LazyLock;

use super::api_types::{
    AddUserBody, ApiResponse, ListResponse, SetLogLevelBody, WsLogField, WsLogRecord,
};
use super::context::AppContext;
use super::helpers::Result;
use super::middleware::AuthUser;
use serde::Deserialize;

use crate::commands::get_data_dir;
use crate::db::User;
use crate::types::UserRole;

static START_TIME: LazyLock<std::time::Instant> = LazyLock::new(std::time::Instant::now);

pub fn router() -> Router<()> {
    Router::new()
        .route("/users", get(list_users).post(add_user))
        .route("/users/{identifier}", delete(remove_user))
        .route("/ws/logs", get(ws_admin_logs))
        .route("/log-level", get(get_log_level).post(set_log_level))
        .route("/server-info", get(get_server_info))
        .route(
            "/base-directory",
            get(get_base_directory).put(set_base_directory),
        )
        .route("/database", get(get_database_info))
        .route("/database/export", post(export_database))
        .route("/database/cleanup", post(cleanup_database))
}

async fn require_admin(auth: &AuthUser) -> Result<()> {
    if auth.role != UserRole::Admin {
        return Err(super::helpers::forbidden("Admin access required"));
    }
    Ok(())
}

#[utoipa::path(get, path = "/api/admin/users", tag = "admin",
    responses((status = 200, body = ApiResponse<ListResponse<User>>))
)]
pub async fn list_users(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<User>>>> {
    require_admin(&auth).await?;
    let users = ctx.db.list_users().await.unwrap_or_default();
    Ok(Json(ApiResponse {
        data: ListResponse { items: users },
    }))
}

#[utoipa::path(post, path = "/api/admin/users", tag = "admin",
    request_body = AddUserBody,
    responses((status = 201, body = ApiResponse<User>))
)]
pub async fn add_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<AddUserBody>,
) -> Result<(StatusCode, Json<ApiResponse<User>>)> {
    require_admin(&auth).await?;
    let role = body
        .role
        .as_deref()
        .and_then(UserRole::parse)
        .unwrap_or(UserRole::User);
    let user = ctx.db.add_user(&body.username, role).await?;
    tracing::info!(
        username = %user.username,
        role = ?user.role,
        actor = %auth.username,
        "user added"
    );
    Ok((StatusCode::CREATED, Json(ApiResponse { data: user })))
}

#[utoipa::path(delete, path = "/api/admin/users/{identifier}", tag = "admin",
    responses((status = 200, body = ApiResponse<User>), (status = 404))
)]
pub async fn remove_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Path(identifier): Path<String>,
) -> Result<Json<ApiResponse<User>>> {
    require_admin(&auth).await?;
    let user = ctx.db.remove_user(&identifier).await?;
    tracing::info!(
        username = %user.username,
        actor = %auth.username,
        "user removed"
    );
    Ok(Json(ApiResponse { data: user }))
}

async fn ws_admin_logs(
    ws: WebSocketUpgrade,
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Response> {
    require_admin(&auth).await?;
    Ok(ws.on_upgrade(move |socket| handle_admin_logs(socket, ctx)))
}

async fn handle_admin_logs(socket: WebSocket, ctx: Arc<AppContext>) {
    let (mut sender, mut receiver) = socket.split();

    // Send buffered logs first
    {
        let buf = ctx.log_buffer.read().await;
        for record in buf.iter() {
            let msg = to_ws_log(record);
            if let Ok(json) = serde_json::to_string(&msg) {
                if sender.send(Message::Text(json.into())).await.is_err() {
                    return;
                }
            }
        }
    }

    // Then subscribe to new logs
    let mut rx = ctx.log_tx.subscribe();
    let send_task = tokio::spawn(async move {
        while let Ok(record) = rx.recv().await {
            let msg = to_ws_log(&record);
            match serde_json::to_string(&msg) {
                Ok(json) => {
                    if sender.send(Message::Text(json.into())).await.is_err() {
                        break;
                    }
                }
                Err(e) => tracing::warn!("Failed to serialize log record: {}", e),
            }
        }
    });

    let recv_task = tokio::spawn(async move { while let Some(Ok(_)) = receiver.next().await {} });

    tokio::select! {
        _ = send_task => {},
        _ = recv_task => {},
    }
}

fn to_ws_log(record: &crate::api::context::LogRecord) -> WsLogRecord {
    WsLogRecord {
        level: record.level.clone(),
        target: record.target.clone(),
        message: record.message.clone(),
        timestamp: record.timestamp,
        source: record.source.clone(),
        fields: record
            .fields
            .iter()
            .map(|f| WsLogField {
                name: f.name.clone(),
                value: f.value.clone(),
            })
            .collect(),
    }
}

#[utoipa::path(get, path = "/api/admin/log-level", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_log_level(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;
    let level = ctx
        .log_level_handle
        .with_current(|f| f.to_string())
        .map_err(|e| super::helpers::internal_error(format!("Failed to get log level: {}", e)))?;
    Ok(Json(serde_json::json!({ "data": { "level": level } })))
}

#[utoipa::path(post, path = "/api/admin/log-level", tag = "admin",
    request_body = SetLogLevelBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn set_log_level(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<SetLogLevelBody>,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;
    let new_filter = tracing_subscriber::EnvFilter::try_new(&body.level)
        .map_err(|e| super::helpers::bad_request(format!("Invalid log level: {}", e)))?;
    ctx.log_level_handle.reload(new_filter).map_err(|e| {
        super::helpers::internal_error(format!("Failed to update log level: {}", e))
    })?;
    let _ = ctx.db.set_setting("log_level", &body.level).await;
    // Propagate the new level to add-ons so they show the same verbosity.
    ctx.addon_manager
        .fire_app_event(
            "log_level_changed",
            &serde_json::json!({ "level": body.level }),
        )
        .await;
    tracing::info!("Log level changed to: {}", body.level);
    Ok(Json(serde_json::json!({ "data": { "level": body.level } })))
}

pub async fn get_server_info(auth: AuthUser) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    let data_dir = get_data_dir(None);
    let uptime = std::time::Instant::now().duration_since(*START_TIME);
    let uptime_str = format!(
        "{}h {}m {}s",
        uptime.as_secs() / 3600,
        (uptime.as_secs() % 3600) / 60,
        uptime.as_secs() % 60
    );

    // Read base directory from config file
    let config_path = data_dir.join("server.json");
    let base_directory = if config_path.exists() {
        std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.get("base_directory").cloned())
            .and_then(|v| v.as_str().map(|s| s.to_string()))
    } else {
        None
    };

    Ok(Json(serde_json::json!({
        "data": {
            "version": env!("CARGO_PKG_VERSION"),
            "uptime": uptime_str,
            "data_dir": data_dir.to_string_lossy(),
            "platform": std::env::consts::OS,
            "pid": std::process::id(),
            "address": "127.0.0.1:50051",
            "base_directory": base_directory,
        }
    })))
}

#[derive(Deserialize)]
pub struct SetBaseDirectoryBody {
    pub base_directory: Option<String>,
}

pub async fn get_base_directory(auth: AuthUser) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    let data_dir = get_data_dir(None);
    let config_path = data_dir.join("server.json");

    let base_directory = if config_path.exists() {
        std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.get("base_directory").cloned())
            .and_then(|v| v.as_str().map(|s| s.to_string()))
    } else {
        None
    };

    Ok(Json(serde_json::json!({
        "data": {
            "base_directory": base_directory,
        }
    })))
}

pub async fn set_base_directory(
    auth: AuthUser,
    Json(body): Json<SetBaseDirectoryBody>,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    let data_dir = get_data_dir(None);
    let config_path = data_dir.join("server.json");

    // Read existing config or create new
    let mut config: serde_json::Value = if config_path.exists() {
        std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(serde_json::json!({}))
    } else {
        serde_json::json!({})
    };

    // Update base_directory
    if let Some(base_dir) = &body.base_directory {
        config["base_directory"] = serde_json::json!(base_dir);
        tracing::info!("Server base directory set to: {}", base_dir);
    } else {
        config.as_object_mut().map(|m| m.remove("base_directory"));
        tracing::info!("Server base directory cleared");
    }

    // Write config back
    std::fs::write(
        &config_path,
        serde_json::to_string_pretty(&config).unwrap_or_default(),
    )
    .map_err(|e| super::helpers::internal_error(format!("Failed to write config: {}", e)))?;

    Ok(Json(serde_json::json!({
        "data": {
            "ok": true,
        }
    })))
}

pub async fn get_database_info(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    let data_dir = get_data_dir(None);
    let db_path = data_dir.join("zem.db");

    let size_mb = if db_path.exists() {
        std::fs::metadata(&db_path)
            .map(|m| m.len() as f64 / 1024.0 / 1024.0)
            .unwrap_or(0.0)
    } else {
        0.0
    };

    let pool = ctx.db.pool();

    let users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let workspaces: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM workspaces")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let projects: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM projects")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let tabs: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM tabs")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let panes: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM panes")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let tasks: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM tasks")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let environments: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM environments")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let notifications: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM notifications")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let addon_data: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM addon_data")
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    let addon_registry: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM addon_registry")
        .fetch_one(pool)
        .await
        .unwrap_or(0);

    Ok(Json(serde_json::json!({
        "data": {
            "path": db_path.to_string_lossy(),
            "size_mb": size_mb,
            "tables": [
                { "name": "users", "rows": users },
                { "name": "workspaces", "rows": workspaces },
                { "name": "projects", "rows": projects },
                { "name": "tabs", "rows": tabs },
                { "name": "panes", "rows": panes },
                { "name": "tasks", "rows": tasks },
                { "name": "environments", "rows": environments },
                { "name": "notifications", "rows": notifications },
                { "name": "addon_data", "rows": addon_data },
                { "name": "addon_registry", "rows": addon_registry },
            ],
            "migration_version": "20250117000000",
        }
    })))
}

pub async fn export_database(auth: AuthUser) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    let data_dir = get_data_dir(None);
    let db_path = data_dir.join("zem.db");
    let backup_path = data_dir.join(format!(
        "zem-backup-{}.db",
        chrono::Utc::now().format("%Y%m%d-%H%M%S")
    ));

    if db_path.exists() {
        std::fs::copy(&db_path, &backup_path).map_err(|e| {
            super::helpers::internal_error(format!("Failed to backup database: {}", e))
        })?;
    }

    tracing::info!(
        backup_path = %backup_path.display(),
        actor = %auth.username,
        "database exported"
    );

    Ok(Json(serde_json::json!({
        "data": {
            "path": backup_path.to_string_lossy(),
        }
    })))
}

pub async fn cleanup_database(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    let deleted = ctx
        .db
        .cleanup_old_addon_data(100)
        .await
        .map_err(|e| super::helpers::internal_error(format!("Failed to cleanup: {}", e)))?;

    tracing::info!(
        rows_deleted = deleted,
        actor = %auth.username,
        "database cleanup ran"
    );

    Ok(Json(serde_json::json!({
        "data": {
            "deleted": deleted,
        }
    })))
}
