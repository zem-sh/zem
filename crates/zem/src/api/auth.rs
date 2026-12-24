//! The unauthenticated entry point and the credential lifecycle.
//!
//! Pairing replaces the old "paste your user UUID" step. A code is minted by
//! someone who is already trusted (locally, or an approved remote admin), is
//! single-use, expires in minutes, and is exchanged for a durable bearer token
//! that the client stores and can revoke. Unlike a UUID, the token is a secret,
//! so presenting it proves something.

use axum::extract::Extension;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::ToSchema;

use super::api_types::{ApiResponse, MAX_NAME_LEN};
use super::context::AppContext;
use super::helpers::Result;
use super::middleware::{bearer_token, AuthUser};
use super::trust::{ClientInfo, Transport};
use crate::types::UserRole;

pub fn router() -> Router<()> {
    Router::new()
        .route("/pair", post(pair))
        .route("/logout", post(logout))
        .route("/whoami", get(whoami))
}

/// `GET /api/info` — what a client can learn before it has any credential.
///
/// Deliberately narrow: enough for the UI to say "this is a zem server, here is
/// how to get onto it", and nothing about the workspace contents or who is in
/// it. Reachable without a credential, so it must never include user data.
#[utoipa::path(get, path = "/api/info", tag = "info",
    responses((status = 200, body = ApiResponse<serde_json::Value>))
)]
pub async fn server_info(
    Extension(ctx): Extension<Arc<AppContext>>,
) -> Json<ApiResponse<serde_json::Value>> {
    let tailnet = ctx.tailnet_status().await;
    Json(ApiResponse {
        data: serde_json::json!({
            "name": "zem",
            "version": env!("CARGO_PKG_VERSION"),
            "data_dir": ctx.data_dir().display().to_string(),
            // How a caller may authenticate, in the order a client should try.
            "transports": ["local", "tailnet", "token"],
            "pairing": {
                "enabled": pairing_allowed_for_external(),
                "over_tailnet": true,
            },
            "tailnet": {
                "installed": tailnet.installed,
                "connected": tailnet.connected,
                "dns_name": tailnet.dns_name,
                "serve_url": tailnet.serve_url,
            },
        }),
    })
}

#[derive(Deserialize, ToSchema)]
pub struct PairBody {
    /// The code as displayed, e.g. `ABCDE-FGHIJ`.
    pub code: String,
    /// Human-readable name for the device asking, shown in the token list.
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub struct PairResponse {
    /// The bearer token. Shown once and never recoverable afterwards.
    pub token: String,
    pub user_uuid: String,
    pub username: String,
    pub role: String,
    pub server_version: String,
}

/// Redeem a pairing code for a durable token.
///
/// This is a public route: the code is the credential. The middleware still
/// classifies the transport and enforces the host and origin rules, and that
/// classification is what decides whether pairing is permitted — redeeming a
/// code over a link zem cannot vouch for would send the resulting bearer token
/// in the clear.
#[utoipa::path(post, path = "/api/auth/pair", tag = "auth",
    request_body = PairBody,
    responses((status = 200, body = ApiResponse<PairResponse>))
)]
pub async fn pair(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(client): Extension<ClientInfo>,
    Json(body): Json<PairBody>,
) -> Response {
    let transport = client.transport;

    if transport == Transport::External && !pairing_allowed_for_external() {
        return (
            StatusCode::FORBIDDEN,
            "Pairing from outside this machine requires Tailscale. Run `zem server remote enable` \
             on the server and connect to the https://…ts.net address, or set \
             ZEM_ALLOW_INSECURE_PAIRING=1 to accept codes over a link you have secured \
             yourself.",
        )
            .into_response();
    }

    let user = match ctx.db.redeem_pairing_code(&body.code).await {
        Ok(Some(user)) => user,
        Ok(None) => {
            tracing::warn!(transport = ?transport, "pairing code rejected");
            return (
                StatusCode::UNAUTHORIZED,
                "That pairing code is invalid, expired, or already used.",
            )
                .into_response();
        }
        Err(e) => {
            tracing::error!("pairing failed: {e:#}");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to verify pairing code",
            )
                .into_response();
        }
    };

    // The label is stored, logged and broadcast to every connected client, and
    // this route is reachable without a credential (the code is the credential),
    // so it gets the same bound as any other stored name.
    if let Some(label) = body.label.as_deref() {
        if label.len() > MAX_NAME_LEN {
            return (
                StatusCode::BAD_REQUEST,
                format!("label exceeds maximum length of {MAX_NAME_LEN}"),
            )
                .into_response();
        }
    }

    let label = body
        .label
        .filter(|l| !l.trim().is_empty())
        .unwrap_or_else(|| default_label(transport));

    let issued = match ctx.db.create_token(&user.uuid, &label, None).await {
        Ok(issued) => issued,
        Err(e) => {
            tracing::error!("failed to mint token: {e:#}");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to create access token",
            )
                .into_response();
        }
    };

    tracing::info!(
        user = %user.username,
        label = %label,
        transport = ?transport,
        "device paired"
    );

    // The owner's clients should see a new device appear without a refresh.
    ctx.broadcast_event(
        "device_paired",
        &serde_json::json!({
            "id": issued.info.id,
            "label": issued.info.label,
            "username": user.username,
        }),
    );

    Json(ApiResponse {
        data: PairResponse {
            token: issued.secret,
            user_uuid: user.uuid,
            username: user.username,
            role: user.role.as_str().to_string(),
            server_version: env!("CARGO_PKG_VERSION").to_string(),
        },
    })
    .into_response()
}

#[derive(Serialize, ToSchema)]
pub struct WhoAmI {
    pub uuid: String,
    pub username: String,
    pub role: String,
    /// `local`, `tailnet` or `token`. Lets the UI explain *why* it has the
    /// access it has, and hide controls that only make sense on one transport.
    pub transport: &'static str,
    /// Whether the current credential is a revocable bearer token.
    pub revocable: bool,
}

/// `GET /api/auth/whoami` — the identity the server assigned to this caller.
///
/// This is what replaces asking the user to type a UUID: the client connects and
/// reads back who it is.
#[utoipa::path(get, path = "/api/auth/whoami", tag = "auth",
    responses((status = 200, body = ApiResponse<WhoAmI>))
)]
pub async fn whoami(auth: AuthUser) -> Json<ApiResponse<WhoAmI>> {
    Json(ApiResponse {
        data: WhoAmI {
            uuid: auth.uuid.clone(),
            username: auth.username.clone(),
            role: auth.role.as_str().to_string(),
            transport: match auth.transport {
                Transport::Local => "local",
                Transport::Tailnet => "tailnet",
                Transport::External => "token",
            },
            revocable: auth.transport == Transport::External,
        },
    })
}

/// Revoke the token this request was made with. Local and tailnet callers have
/// no token to revoke, so they get a clear refusal instead of a no-op 200.
#[derive(Serialize, ToSchema)]
pub struct LogoutResponse {
    pub revoked: bool,
}

#[utoipa::path(post, path = "/api/auth/logout", tag = "auth",
    responses((status = 200, body = ApiResponse<LogoutResponse>))
)]
pub async fn logout(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    req: axum::extract::Request,
) -> Result<Json<ApiResponse<LogoutResponse>>> {
    if auth.role == UserRole::Admin && auth.transport == Transport::Local {
        // Nothing to give up: the machine is the credential.
        return Ok(Json(ApiResponse {
            data: LogoutResponse { revoked: false },
        }));
    }

    let plain = bearer_token(req.headers()).unwrap_or_default();
    let principal = ctx.db.principal_for_token(&plain).await?;
    match principal {
        Some(p) => {
            ctx.db.delete_token(&p.token_id).await?;
            tracing::info!(user = %auth.username, "token revoked by its holder");
            Ok(Json(ApiResponse {
                data: LogoutResponse { revoked: true },
            }))
        }
        None => Err(super::helpers::unauthorized(
            "This connection is not carried by a revocable token",
        )),
    }
}

/// `ZEM_ALLOW_INSECURE_PAIRING` gates pairing on a directly-reachable listener,
/// where the code and the resulting token cross a network zem cannot vouch for.
fn pairing_allowed_for_external() -> bool {
    std::env::var("ZEM_ALLOW_INSECURE_PAIRING")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

fn default_label(transport: Transport) -> String {
    match transport {
        Transport::Local => "this machine".to_string(),
        Transport::Tailnet => "tailnet device".to_string(),
        Transport::External => "paired device".to_string(),
    }
}
