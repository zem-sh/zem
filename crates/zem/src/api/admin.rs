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
    validate_optional_string, AddUserBody, ApiResponse, ListResponse, SetDefaultLayoutBody,
    SetLogLevelBody, WsLogField, WsLogRecord, MAX_DESCRIPTION_LEN,
};
use super::context::AppContext;
use super::helpers::{bad_request, internal_error, not_found, Result};
use super::middleware::{spawn_stream_watchdog, AuthUser};
use serde::Deserialize;
use utoipa::ToSchema;

use crate::commands::get_data_dir;
use crate::db::{PairingCodeInfo, TailnetIdentity, TokenInfo, User};
use crate::types::UserRole;

static START_TIME: LazyLock<std::time::Instant> = LazyLock::new(std::time::Instant::now);

/// Longest lifetime a credential may be minted with: one year.
///
/// The value reaches date arithmetic, so an unbounded one used to be a way to
/// abort the server from an authenticated request. It is also not a number
/// anyone means, so it is refused rather than clamped.
const MAX_TTL_MINUTES: i64 = 525_600;

fn validate_ttl(ttl_minutes: Option<i64>) -> Result<()> {
    if let Some(minutes) = ttl_minutes {
        if !(1..=MAX_TTL_MINUTES).contains(&minutes) {
            return Err(bad_request(format!(
                "ttl_minutes must be between 1 and {MAX_TTL_MINUTES}"
            )));
        }
    }
    Ok(())
}

pub fn router() -> Router<()> {
    Router::new()
        .route("/users", get(list_users).post(add_user))
        .route("/users/{identifier}", delete(remove_user))
        .route("/ws/logs", get(ws_admin_logs))
        .route("/log-level", get(get_log_level).post(set_log_level))
        .route(
            "/default-layout",
            get(get_default_layout).post(set_default_layout),
        )
        .route("/server-info", get(get_server_info))
        .route(
            "/base-directory",
            get(get_base_directory).put(set_base_directory),
        )
        .route("/database", get(get_database_info))
        .route("/database/export", post(export_database))
        .route("/database/cleanup", post(cleanup_database))
        // Paired devices and their credentials.
        .route("/tokens", get(list_tokens).post(create_token))
        .route("/tokens/{id}", delete(revoke_token))
        .route(
            "/pairing-codes",
            get(list_pairing_codes).post(create_pairing_code),
        )
        .route("/pairing-codes/{id}", delete(revoke_pairing_code))
        // Who the tailnet may speak as.
        .route(
            "/tailnet",
            get(list_tailnet_identities).delete(deny_tailnet_login),
        )
        .route("/tailnet/approve", post(approve_tailnet_login))
        // Tailscale Serve publishing.
        .route("/remote", get(remote_status))
        .route("/remote/enable", post(remote_enable))
        .route("/remote/disable", post(remote_disable))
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
    Ok(ws.on_upgrade(move |socket| handle_admin_logs(socket, ctx, auth)))
}

async fn handle_admin_logs(socket: WebSocket, ctx: Arc<AppContext>, auth: AuthUser) {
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
    let mut send_task = tokio::spawn(async move {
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

    let mut recv_task =
        tokio::spawn(async move { while let Some(Ok(_)) = receiver.next().await {} });

    // The log feed carries server-wide state, so an admin whose account or
    // device is cut off must stop receiving it, not just fail the next request.
    let mut watchdog = spawn_stream_watchdog(ctx.db.clone(), &auth);
    let mut revoked = false;

    tokio::select! {
        _ = &mut send_task => {},
        _ = &mut recv_task => {},
        _ = &mut watchdog => { revoked = true; },
    }

    watchdog.abort();

    // The socket halves are owned by these tasks; aborting them is what closes
    // the connection when the identity behind the feed is revoked.
    if revoked {
        send_task.abort();
        recv_task.abort();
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

#[utoipa::path(get, path = "/api/admin/default-layout", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
pub async fn get_default_layout(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;
    let layout_type = ctx
        .db
        .default_layout_type()
        .await
        .map_err(|e| internal_error(format!("Failed to read default layout: {}", e)))?;
    // A stored add-on layout stays selected even while its add-on is not
    // loaded, so a client can show it as unavailable instead of it silently
    // reverting to tiling.
    let available = crate::layout::host::engine_available(&ctx.addon_manager, &layout_type).await;
    Ok(Json(serde_json::json!({
        "data": { "layout_type": layout_type, "available": available }
    })))
}

#[utoipa::path(post, path = "/api/admin/default-layout", tag = "admin",
    request_body = SetDefaultLayoutBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 400), (status = 403))
)]
pub async fn set_default_layout(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<SetDefaultLayoutBody>,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;
    let layout_type = body.layout_type.trim();
    // Engine ids are open-ended — an add-on registers `<addon>:<layout>` — so
    // validate against the engines this server can run right now, the same
    // check a tab's own engine switch runs.
    super::layout::require_engine(&ctx, layout_type).await?;
    ctx.db
        .set_setting(crate::layout::DEFAULT_LAYOUT_SETTING_KEY, layout_type)
        .await
        .map_err(|e| internal_error(format!("Failed to save default layout: {}", e)))?;
    tracing::info!("Default layout changed to: {}", layout_type);
    Ok(Json(
        serde_json::json!({ "data": { "layout_type": layout_type } }),
    ))
}

#[utoipa::path(get, path = "/api/admin/server-info", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
pub async fn get_server_info(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>> {
    require_admin(&auth).await?;

    // The live data directory the server opened, not whatever `--dir` would
    // resolve to for this process.
    let data_dir = ctx.data_dir().to_path_buf();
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
            "address": format!("{}:{}", ctx.access.bind_host(), ctx.access.bind_port()),
            "base_directory": base_directory,
        }
    })))
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct SetBaseDirectoryBody {
    pub base_directory: Option<String>,
}

#[utoipa::path(get, path = "/api/admin/base-directory", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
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

#[utoipa::path(put, path = "/api/admin/base-directory", tag = "admin",
    request_body = SetBaseDirectoryBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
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

#[utoipa::path(get, path = "/api/admin/database", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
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
    let sessions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sessions")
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
                { "name": "sessions", "rows": sessions },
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

#[utoipa::path(post, path = "/api/admin/database/export", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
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

#[utoipa::path(post, path = "/api/admin/database/cleanup", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 403))
)]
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

// ─── Connection credentials ────────────────────────────────────────────────
//
// The old admin surface had one identity control: a user list with a UUID column
// that an operator copied into each client. These routes replace that. A device
// gets a revocable token by redeeming a pairing code, a tailnet login is approved
// or denied by name, and nothing here ever hands a stored secret back out.

#[utoipa::path(get, path = "/api/admin/tokens", tag = "admin",
    responses((status = 200, body = ApiResponse<ListResponse<TokenInfo>>))
)]
pub async fn list_tokens(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<TokenInfo>>>> {
    require_admin(&auth).await?;
    Ok(Json(ApiResponse {
        data: ListResponse {
            items: ctx.db.list_tokens().await?,
        },
    }))
}

#[derive(Deserialize, ToSchema)]
pub struct CreateTokenBody {
    /// Name shown in the device list, e.g. "work laptop".
    pub label: String,
    /// Minutes until the token stops working. Omitted means it does not expire.
    pub ttl_minutes: Option<i64>,
}

#[utoipa::path(post, path = "/api/admin/tokens", tag = "admin",
    request_body = CreateTokenBody,
    responses((status = 201, body = ApiResponse<serde_json::Value>))
)]
pub async fn create_token(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateTokenBody>,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    require_admin(&auth).await?;
    validate_ttl(body.ttl_minutes)?;
    let issued = ctx
        .db
        .create_token(&auth.uuid, &body.label, body.ttl_minutes)
        .await?;
    tracing::info!(label = %body.label, actor = %auth.username, "token created");
    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({
                // Returned once. The server keeps only a digest.
                "token": issued.secret,
                "id": issued.info.id,
                "label": issued.info.label,
                "hint": issued.info.hint,
                "expires_at": issued.info.expires_at,
            }),
        }),
    ))
}

#[utoipa::path(delete, path = "/api/admin/tokens/{id}", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn revoke_token(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    require_admin(&auth).await?;
    if !ctx.db.revoke_token(&id).await? {
        return Err(not_found("token not found"));
    }
    tracing::info!(token = %id, actor = %auth.username, "token revoked");
    Ok(Json(ApiResponse {
        data: serde_json::json!({ "revoked": true, "id": id }),
    }))
}

#[utoipa::path(get, path = "/api/admin/pairing-codes", tag = "admin",
    responses((status = 200, body = ApiResponse<ListResponse<PairingCodeInfo>>))
)]
pub async fn list_pairing_codes(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<PairingCodeInfo>>>> {
    require_admin(&auth).await?;
    Ok(Json(ApiResponse {
        data: ListResponse {
            items: ctx.db.list_pairing_codes().await?,
        },
    }))
}

#[derive(Deserialize, ToSchema)]
pub struct CreatePairingCodeBody {
    /// Minutes the code stays redeemable. Defaults to 10.
    pub ttl_minutes: Option<i64>,
    /// Free text so several outstanding codes can be told apart.
    #[serde(default)]
    pub note: Option<String>,
    /// Grant the code the caller's own identity. A different user requires an
    /// admin, so an ordinary user cannot mint access for someone else.
    #[serde(default)]
    pub user_uuid: Option<String>,
}

#[utoipa::path(post, path = "/api/admin/pairing-codes", tag = "admin",
    request_body = CreatePairingCodeBody,
    responses((status = 201, body = ApiResponse<serde_json::Value>))
)]
pub async fn create_pairing_code(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreatePairingCodeBody>,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    let target = match body.user_uuid.as_deref() {
        Some(uuid) if uuid != auth.uuid => {
            require_admin(&auth).await?;
            ctx.db
                .get_user(uuid)
                .await?
                .ok_or_else(|| not_found("user not found"))?
                .uuid
        }
        _ => auth.uuid.clone(),
    };

    // A non-admin may mint a code for themselves, so this route is reachable
    // without admin rights: the note is stored and re-emitted in the device
    // list, and an unbounded one is a storage and broadcast amplifier.
    validate_optional_string(body.note.as_deref(), "note", MAX_DESCRIPTION_LEN)
        .map_err(bad_request)?;
    validate_ttl(body.ttl_minutes)?;

    let (code, info) = ctx
        .db
        .create_pairing_code(
            &target,
            &auth.username,
            body.note.as_deref().unwrap_or(""),
            body.ttl_minutes,
        )
        .await?;

    tracing::info!(actor = %auth.username, "pairing code created");
    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({
                // The code itself, shown once.
                "code": code,
                "id": info.id,
                "expires_at": info.expires_at,
            }),
        }),
    ))
}

#[utoipa::path(delete, path = "/api/admin/pairing-codes/{id}", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn revoke_pairing_code(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    require_admin(&auth).await?;
    if !ctx.db.revoke_pairing_code(&id).await? {
        return Err(not_found("pairing code not found"));
    }
    Ok(Json(ApiResponse {
        data: serde_json::json!({ "revoked": true }),
    }))
}

#[utoipa::path(get, path = "/api/admin/tailnet", tag = "admin",
    responses((status = 200, body = ApiResponse<ListResponse<TailnetIdentity>>))
)]
pub async fn list_tailnet_identities(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<TailnetIdentity>>>> {
    require_admin(&auth).await?;
    Ok(Json(ApiResponse {
        data: ListResponse {
            items: ctx.db.list_tailnet_identities().await?,
        },
    }))
}

#[derive(Deserialize, ToSchema)]
pub struct ApproveTailnetBody {
    pub login: String,
    /// Attach the login to an existing user instead of creating one.
    #[serde(default)]
    pub user_uuid: Option<String>,
}

#[utoipa::path(post, path = "/api/admin/tailnet/approve", tag = "admin",
    request_body = ApproveTailnetBody,
    responses((status = 200, body = ApiResponse<User>))
)]
pub async fn approve_tailnet_login(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<ApproveTailnetBody>,
) -> Result<Json<ApiResponse<User>>> {
    require_admin(&auth).await?;
    let known = ctx.db.tailnet_identity(&body.login).await?;
    let display = known
        .as_ref()
        .map(|identity| identity.display_name.clone())
        .unwrap_or_default();

    let user = ctx
        .db
        .approve_tailnet_login(&body.login, &display, body.user_uuid.as_deref())
        .await?;

    tracing::info!(login = %body.login, user = %user.username, actor = %auth.username, "tailnet login approved");
    ctx.broadcast_event(
        "access_approved",
        &serde_json::json!({ "login": body.login, "username": user.username }),
    );
    Ok(Json(ApiResponse { data: user }))
}

#[derive(Deserialize, ToSchema)]
pub struct TailnetLoginBody {
    pub login: String,
}

#[utoipa::path(delete, path = "/api/admin/tailnet", tag = "admin",
    request_body = TailnetLoginBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn deny_tailnet_login(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<TailnetLoginBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    require_admin(&auth).await?;
    if !ctx.db.remove_tailnet_identity(&body.login).await? {
        return Err(not_found("tailnet login not known"));
    }
    tracing::info!(login = %body.login, actor = %auth.username, "tailnet login removed");
    Ok(Json(ApiResponse {
        data: serde_json::json!({ "removed": true, "login": body.login }),
    }))
}

// ─── Remote access (Tailscale) ─────────────────────────────────────────────

#[utoipa::path(get, path = "/api/admin/remote", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn remote_status(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    require_admin(&auth).await?;
    let mut status = crate::remote::detect().await;
    if status.connected && crate::remote::serving_port(ctx.access.bind_port()).await {
        if let Some(dns_name) = status.dns_name.clone() {
            status.serve_url = Some(format!("https://{dns_name}"));
        }
    } else {
        status.serve_url = None;
    }
    ctx.set_tailnet_published(
        status
            .dns_name
            .clone()
            .filter(|_| status.serve_url.is_some()),
    )
    .await;
    Ok(Json(ApiResponse {
        data: serde_json::to_value(status).map_err(internal_error)?,
    }))
}

#[derive(Deserialize, ToSchema)]
pub struct RemoteEnableBody {
    /// Port to publish. Defaults to the port the server is listening on.
    #[serde(default)]
    pub port: Option<u16>,
}

#[utoipa::path(post, path = "/api/admin/remote/enable", tag = "admin",
    request_body = RemoteEnableBody,
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn remote_enable(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<RemoteEnableBody>,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    require_admin(&auth).await?;
    let port = body.port.unwrap_or_else(|| ctx.access.bind_port());

    let status = crate::remote::enable_serve(&ctx.access.bind_host().to_string(), port)
        .await
        .map_err(bad_request)?;

    // The tailnet name becomes a permitted Host and Origin, so the app can be
    // loaded from it and still call the API.
    ctx.set_tailnet_published(status.dns_name.clone()).await;

    // A freshly published server has no way in yet, so hand back a code with the
    // status rather than making the operator run a second command.
    let (code, info) = ctx
        .db
        .create_pairing_code(&auth.uuid, &auth.username, "tailscale", None)
        .await?;

    tracing::info!(
        actor = %auth.username,
        url = status.serve_url.as_deref().unwrap_or(""),
        "remote access enabled"
    );

    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "status": status,
            "pairing_code": code,
            "code_expires_at": info.expires_at,
            "instruction": "Open the URL above on another device that is on the same \
                            Tailscale network, and enter this code when asked.",
        }),
    }))
}

#[utoipa::path(post, path = "/api/admin/remote/disable", tag = "admin",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn remote_disable(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    require_admin(&auth).await?;
    crate::remote::disable_serve().await.map_err(bad_request)?;
    ctx.set_tailnet_published(None).await;
    tracing::info!(actor = %auth.username, "remote access disabled");
    Ok(Json(ApiResponse {
        data: serde_json::json!({ "published": false }),
    }))
}
