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
use super::middleware::AuthUser;
use crate::types::UserRole;

#[derive(Deserialize)]
pub struct TokenRequest {
    /// WebSocket type: "events", "pane", or "task"
    pub kind: String,
    /// For "pane": pane_id, for "task": run_id
    pub resource_id: Option<i32>,
    /// For "events": workspace_id
    pub workspace_id: Option<i32>,
}

#[derive(Serialize)]
pub struct TokenResponse {
    pub token: String,
}

#[derive(Debug, Clone)]
pub struct WsToken {
    pub id: String,
    pub user_uuid: String,
    pub kind: String,
    pub resource_id: Option<i32>,
    pub workspace_id: Option<i32>,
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

    /// Store a token and return its ID
    pub async fn insert(&self, token: WsToken) -> String {
        let id = token.id.clone();
        self.tokens.write().await.insert(id.clone(), token);
        id
    }

    /// Consume a token (one-time use) - returns the token if valid, None if already used
    pub async fn consume(&self, id: &str) -> Option<WsToken> {
        self.tokens.write().await.remove(id)
    }
}

pub fn router() -> Router<()> {
    Router::new().route("/ws-token", post(generate_ws_token))
}

/// Generate a one-time-use token for WebSocket connections
pub async fn generate_ws_token(
    Extension(ctx): Extension<Arc<AppContext>>,
    Extension(token_registry): Extension<TokenRegistry>,
    auth: AuthUser,
    Json(req): Json<TokenRequest>,
) -> Result<Json<TokenResponse>, Response> {
    // Validate access based on kind
    match req.kind.as_str() {
        "events" => {
            if let Some(ws_id) = req.workspace_id {
                ctx.db
                    .get_user_workspace_role(ws_id, &auth.uuid)
                    .await
                    .map_err(|_| {
                        (
                            StatusCode::INTERNAL_SERVER_ERROR,
                            "Failed to check workspace access",
                        )
                            .into_response()
                    })?
                    .ok_or_else(|| {
                        (StatusCode::FORBIDDEN, "No access to workspace").into_response()
                    })?;
            }
        }
        "pane" => {
            let pane_id = req.resource_id.ok_or_else(|| {
                (
                    StatusCode::BAD_REQUEST,
                    "resource_id required for pane token",
                )
                    .into_response()
            })?;

            // Check pane access via tab -> project -> workspace
            let pane = ctx
                .db
                .get_pane(pane_id)
                .await
                .map_err(|_| {
                    (StatusCode::INTERNAL_SERVER_ERROR, "Failed to get pane").into_response()
                })?
                .ok_or_else(|| (StatusCode::NOT_FOUND, "Pane not found").into_response())?;

            let tab = ctx
                .db
                .get_tab(pane.tab_id)
                .await
                .map_err(|_| {
                    (StatusCode::INTERNAL_SERVER_ERROR, "Failed to get tab").into_response()
                })?
                .ok_or_else(|| (StatusCode::NOT_FOUND, "Tab not found").into_response())?;

            let project = ctx
                .db
                .get_project(tab.project_id)
                .await
                .map_err(|_| {
                    (StatusCode::INTERNAL_SERVER_ERROR, "Failed to get project").into_response()
                })?
                .ok_or_else(|| (StatusCode::NOT_FOUND, "Project not found").into_response())?;

            ctx.db
                .get_user_workspace_role(project.workspace_id, &auth.uuid)
                .await
                .map_err(|_| {
                    (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Failed to check workspace access",
                    )
                        .into_response()
                })?
                .ok_or_else(|| (StatusCode::FORBIDDEN, "No access to workspace").into_response())?;
        }
        "task" => {
            // Task access is currently open to all authenticated users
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

    let kind = req.kind;
    let workspace_id = req.workspace_id;
    let resource_id = req.resource_id;

    tracing::info!(
        user = %auth.username,
        kind = %kind,
        workspace_id = workspace_id,
        resource_id = resource_id,
        "ws token issued"
    );

    let token = WsToken {
        id: Uuid::new_v4().to_string(),
        user_uuid: auth.uuid.clone(),
        kind,
        resource_id,
        workspace_id,
    };

    let token_id = token_registry.insert(token).await;

    Ok(Json(TokenResponse { token: token_id }))
}
