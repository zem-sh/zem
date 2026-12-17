use std::sync::Arc;

use axum::http::StatusCode;
use axum::routing::get;
use axum::{Extension, Json, Router};
use serde::Deserialize;
use utoipa::ToSchema;

use super::api_types::ApiResponse;
use super::context::AppContext;
use super::guard::{check_access, Permission};
use super::helpers::Result;
use super::middleware::AuthUser;

use crate::db::Database;

/// How long after the last "active" report a client is still considered
/// active. Clients heartbeat every 10s while visible, so this tolerates a
/// couple of missed beats; a client that stops reporting (crashed tab,
/// network loss) is treated as inactive.
pub const CLIENT_ACTIVE_WINDOW_MS: i64 = 15_000;

pub(crate) const CLIENT_ACTIVE_AT_KEY: &str = "client_active_at";

pub fn router() -> Router<()> {
    Router::new().route("/focus", get(get_client_focus).put(set_client_focus))
}

#[derive(Deserialize, ToSchema)]
pub struct ClientFocusBody {
    pub active: bool,
}

/// Whether any client reported being active within `CLIENT_ACTIVE_WINDOW_MS`.
/// No stored report means no client has ever checked in, i.e. inactive.
pub async fn is_client_active(db: &Database) -> bool {
    let stored = match db.get_setting(CLIENT_ACTIVE_AT_KEY).await {
        Ok(stored) => stored,
        Err(e) => {
            tracing::warn!("failed to read client focus state: {e:#}");
            return false;
        }
    };
    let Some(millis) = stored.and_then(|s| s.parse::<i64>().ok()) else {
        return false;
    };
    let now = now_millis();
    now - millis <= CLIENT_ACTIVE_WINDOW_MS
}

fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Last reported client activity state (visible window / focused browser tab).
#[utoipa::path(get, path = "/api/client/focus", tag = "client",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn get_client_focus(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<serde_json::Value>>> {
    let _ = &auth;
    let active = is_client_active(&ctx.db).await;
    let last_active_at = ctx
        .db
        .get_setting(CLIENT_ACTIVE_AT_KEY)
        .await?
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&m| m > 0);
    Ok(Json(ApiResponse {
        data: serde_json::json!({
            "active": active,
            "last_active_at": last_active_at,
        }),
    }))
}

/// Clients report visibility changes and heartbeat while active, so the
/// server can tell whether anyone is looking at the app.
#[utoipa::path(put, path = "/api/client/focus", tag = "client",
    request_body = ClientFocusBody,
    responses((status = 200))
)]
pub async fn set_client_focus(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<ClientFocusBody>,
) -> Result<StatusCode> {
    check_access(&auth, &Permission::Write)?;
    let value = if body.active {
        now_millis().to_string()
    } else {
        "0".to_string()
    };
    ctx.db.set_setting(CLIENT_ACTIVE_AT_KEY, &value).await?;
    Ok(StatusCode::OK)
}
