use axum::extract::Extension;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

use super::context::AppContext;
use super::guard::{role_has_permission, Permission};
use super::middleware::AuthUser;
use crate::types::UserRole;

#[derive(Deserialize, utoipa::ToSchema)]
pub struct TokenRequest {
    /// WebSocket type: "events", "pane", or "task"
    pub kind: String,
    /// For "pane": pane_id, for "task": run_id
    pub resource_id: Option<i32>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct TokenResponse {
    pub token: String,
}

/// A one-time WebSocket credential.
///
/// Browsers do not apply CORS to a WebSocket handshake, so without this any page
/// the owner visits could open `/ws/panes/1/stream` against a trusted loopback
/// server. The token is minted by an authenticated REST call, is consumed on
/// first use, and records the resource it was minted for so the stream handler
/// can refuse a token minted for a different pane.
#[derive(Debug, Clone)]
pub struct WsToken {
    pub id: String,
    pub user_uuid: String,
    pub kind: String,
    pub resource_id: Option<i32>,
    /// The bearer token the minting call was authenticated with, when it had
    /// one. A stream may only open while that credential is still live, so a
    /// device revoked inside the token's lifetime cannot use it.
    pub parent_token_id: Option<String>,
    /// Wall clock after which the token is dead even if never redeemed, so a
    /// client that requests a token and never opens the socket cannot leave
    /// entries accumulating forever.
    pub expires_at: std::time::Instant,
}

impl WsToken {
    pub fn lifetime() -> std::time::Duration {
        std::time::Duration::from_secs(60)
    }

    pub fn for_resource(&self, kind: &str, resource_id: i32) -> bool {
        self.kind == kind && self.resource_id == Some(resource_id)
    }
}

/// Registry for one-time-use WebSocket tokens
#[derive(Clone, Default)]
pub struct TokenRegistry {
    tokens: Arc<RwLock<HashMap<String, WsToken>>>,
}

impl TokenRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Store a token and return its ID, dropping anything already expired.
    pub async fn insert(&self, token: WsToken) -> String {
        let id = token.id.clone();
        let mut tokens = self.tokens.write().await;
        let now = std::time::Instant::now();
        tokens.retain(|_, existing| existing.expires_at > now);
        tokens.insert(id.clone(), token);
        id
    }

    /// Consume a token (one-time use) - returns the token if valid and unexpired.
    pub async fn consume(&self, id: &str) -> Option<WsToken> {
        let token = self.tokens.write().await.remove(id)?;
        (token.expires_at > std::time::Instant::now()).then_some(token)
    }

    /// Read the `token=` value out of a query string, if present.
    pub fn from_query(query: Option<&str>) -> Option<String> {
        query?.split('&').find_map(|pair| {
            let mut parts = pair.splitn(2, '=');
            match (parts.next()?, parts.next()?) {
                ("token", value) => Some(value.to_string()),
                _ => None,
            }
        })
    }

    pub async fn len(&self) -> usize {
        self.tokens.read().await.len()
    }
}

pub fn router() -> Router<()> {
    Router::new().route("/ws-token", post(generate_ws_token))
}

/// Generate a one-time-use token for WebSocket connections
#[utoipa::path(post, path = "/api/auth/ws-token", tag = "auth",
    request_body = TokenRequest,
    responses((status = 200, body = TokenResponse), (status = 400), (status = 404))
)]
pub async fn generate_ws_token(
    Extension(token_registry): Extension<TokenRegistry>,
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(req): Json<TokenRequest>,
) -> Result<Json<TokenResponse>, Response> {
    // Validate access based on kind. A token is scoped to one resource, so a
    // resource kind must name the resource it will stream.
    match req.kind.as_str() {
        "events" => {
            // Events are the server-wide feed; any authenticated caller may
            // listen, and the payload is already filtered by what they can see.
        }
        "pane" => {
            let pane_id = req.resource_id.ok_or_else(|| {
                (
                    StatusCode::BAD_REQUEST,
                    "resource_id required for pane token",
                )
                    .into_response()
            })?;
            // A pane stream is terminal I/O — keystrokes in, screen out — so it
            // is a write surface. Refuse to mint one for a caller who may only
            // read, rather than handing out a credential the stream will reject.
            if !role_has_permission(&auth.role, &Permission::Write) {
                return Err((
                    StatusCode::FORBIDDEN,
                    "Write access is required to stream a pane",
                )
                    .into_response());
            }
            // Reject up front rather than handing out a token for a pane that
            // does not exist and would fail at the stream anyway.
            let exists = ctx
                .db
                .get_pane(pane_id)
                .await
                .map(|pane| pane.is_some())
                .unwrap_or(false);
            if !exists {
                return Err((StatusCode::NOT_FOUND, format!("no pane {pane_id}")).into_response());
            }
        }
        "task" => {
            // Task run output is readable by any authenticated caller; runs are
            // server-wide state, not per-user.
            if req.resource_id.is_none() {
                return Err((
                    StatusCode::BAD_REQUEST,
                    "resource_id required for task token",
                )
                    .into_response());
            }
        }
        "admin" => {
            if auth.role != UserRole::Admin {
                return Err((StatusCode::FORBIDDEN, "Admin access required").into_response());
            }
        }
        _ => {
            return Err((StatusCode::BAD_REQUEST, "Invalid token kind").into_response());
        }
    }

    let token = WsToken {
        id: Uuid::new_v4().to_string(),
        user_uuid: auth.uuid.clone(),
        kind: req.kind.clone(),
        resource_id: req.resource_id,
        parent_token_id: auth.credential.clone(),
        expires_at: std::time::Instant::now() + WsToken::lifetime(),
    };

    tracing::debug!(
        user = %auth.username,
        kind = %req.kind,
        resource_id = ?req.resource_id,
        transport = ?auth.transport,
        "ws token issued"
    );

    let token_id = token_registry.insert(token).await;

    Ok(Json(TokenResponse { token: token_id }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn token(kind: &str, resource_id: Option<i32>, ttl: std::time::Duration) -> WsToken {
        WsToken {
            id: Uuid::new_v4().to_string(),
            user_uuid: "user-1".to_string(),
            kind: kind.to_string(),
            resource_id,
            parent_token_id: None,
            expires_at: std::time::Instant::now() + ttl,
        }
    }

    #[tokio::test]
    async fn a_token_can_only_be_consumed_once() {
        let registry = TokenRegistry::new();
        let id = registry
            .insert(token("pane", Some(7), WsToken::lifetime()))
            .await;
        assert!(registry.consume(&id).await.is_some());
        assert!(registry.consume(&id).await.is_none(), "replay must fail");
    }

    #[tokio::test]
    async fn an_expired_token_is_not_consumable() {
        let registry = TokenRegistry::new();
        let id = registry
            .insert(token("pane", Some(7), std::time::Duration::ZERO))
            .await;
        tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        assert!(registry.consume(&id).await.is_none());
    }

    #[tokio::test]
    async fn insert_prunes_tokens_that_expired_without_being_used() {
        let registry = TokenRegistry::new();
        for _ in 0..20 {
            registry
                .insert(token("pane", Some(1), std::time::Duration::ZERO))
                .await;
        }
        tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        registry
            .insert(token("events", None, WsToken::lifetime()))
            .await;
        assert_eq!(
            registry.len().await,
            1,
            "abandoned tokens must not accumulate"
        );
    }

    #[test]
    fn resource_binding_is_exact() {
        let pane7 = token("pane", Some(7), WsToken::lifetime());
        assert!(pane7.for_resource("pane", 7));
        // The bug this guards: a token minted for one pane streaming another.
        assert!(!pane7.for_resource("pane", 8));
        assert!(!pane7.for_resource("task", 7));
        // An events token names no resource and must not satisfy a stream.
        let events = token("events", None, WsToken::lifetime());
        assert!(!events.for_resource("pane", 7));
    }
}

impl<S> axum::extract::FromRequestParts<S> for WsToken
where
    S: Send + Sync,
{
    type Rejection = Response;

    /// Read the token the auth middleware already validated and consumed.
    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        _state: &S,
    ) -> Result<Self, Self::Rejection> {
        parts.extensions.get::<WsToken>().cloned().ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                "This WebSocket requires a one-time token",
            )
                .into_response()
        })
    }
}
