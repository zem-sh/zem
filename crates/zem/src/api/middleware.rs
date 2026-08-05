use std::sync::Arc;

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Extension;

use super::context::AppContext;
use super::token::TokenRegistry;
use crate::types::UserRole;

#[derive(Clone, Debug)]
pub struct AuthUser {
    pub uuid: String,
    pub username: String,
    pub role: UserRole,
}

impl<S> FromRequestParts<S> for AuthUser
where
    S: Send + Sync,
{
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<AuthUser>()
            .cloned()
            .ok_or_else(|| (StatusCode::UNAUTHORIZED, "Not authenticated").into_response())
    }
}

const SKIP_AUTH_PREFIXES: &[&str] = &[];

pub async fn auth_middleware(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(token_registry): Extension<TokenRegistry>,
    mut req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let path = req.uri().path().to_string();

    if SKIP_AUTH_PREFIXES.iter().any(|prefix| path.starts_with(prefix)) {
        return next.run(req).await;
    }

    // For WebSocket connections, validate the token from query params
    if path.contains("/ws/") {
        return ws_auth_middleware(ctx, token_registry, req, next).await;
    }

    // For REST endpoints, use X-User-UUID header
    let user_uuid = match req
        .headers()
        .get("X-User-UUID")
        .and_then(|v| v.to_str().ok())
    {
        Some(uuid) => uuid.to_string(),
        None => {
            return (StatusCode::UNAUTHORIZED, "Missing user UUID header").into_response();
        }
    };

    match ctx.db.get_user(&user_uuid).await {
        Ok(Some(user)) => {
            req.extensions_mut().insert(AuthUser { uuid: user_uuid, username: user.username, role: user.role });
            next.run(req).await
        }
        Ok(None) => {
            tracing::warn!(
                user_uuid = %user_uuid,
                path = %path,
                "auth failed: unknown user uuid"
            );
            (StatusCode::UNAUTHORIZED, "Invalid user UUID").into_response()
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to verify user",
        )
            .into_response(),
    }
}

async fn ws_auth_middleware(
    ctx: Arc<AppContext>,
    token_registry: TokenRegistry,
    mut req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    // Extract token from query params
    let token_id = req
        .uri()
        .query()
        .and_then(|q| {
            q.split('&').find_map(|pair| {
                let mut parts = pair.splitn(2, '=');
                let key = parts.next()?;
                let value = parts.next()?;
                if key == "token" { Some(value.to_string()) } else { None }
            })
        });

    let token_id = match token_id {
        Some(t) => t,
        None => {
            return (StatusCode::UNAUTHORIZED, "Missing token").into_response();
        }
    };

    // Consume the token (one-time use)
    let ws_token = match token_registry.consume(&token_id).await {
        Some(token) => token,
        None => {
            tracing::warn!("WebSocket token not found or already used: {}", token_id);
            return (StatusCode::UNAUTHORIZED, "Invalid or already used token").into_response();
        }
    };

    // Look up user
    match ctx.db.get_user(&ws_token.user_uuid).await {
        Ok(Some(user)) => {
            let user_uuid = ws_token.user_uuid.clone();
            // Store token info in extensions for WebSocket handlers
            req.extensions_mut().insert(AuthUser {
                uuid: user_uuid,
                username: user.username,
                role: user.role,
            });
            req.extensions_mut().insert(ws_token);
            next.run(req).await
        }
        Ok(None) => (StatusCode::UNAUTHORIZED, "Invalid user").into_response(),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to verify user",
        )
            .into_response(),
    }
}
