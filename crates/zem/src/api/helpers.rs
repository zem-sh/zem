use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;

use crate::types::Event;

use super::guard::GuardError;

pub struct AppError {
    pub error: anyhow::Error,
    pub status: StatusCode,
}

impl<E: Into<anyhow::Error>> From<E> for AppError {
    fn from(err: E) -> Self {
        AppError {
            error: err.into(),
            status: StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl From<GuardError> for AppError {
    fn from(err: GuardError) -> Self {
        match err {
            GuardError::Unauthorized => AppError {
                error: anyhow::anyhow!("Missing user authentication"),
                status: StatusCode::UNAUTHORIZED,
            },
            GuardError::Forbidden => AppError {
                error: anyhow::anyhow!("Not a workspace member"),
                status: StatusCode::FORBIDDEN,
            },
            GuardError::InternalError => AppError {
                error: anyhow::anyhow!("Failed to check permissions"),
                status: StatusCode::INTERNAL_SERVER_ERROR,
            },
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        tracing::warn!("API error ({}): {}", self.status, self.error);
        let body = serde_json::json!({ "error": self.status.canonical_reason().unwrap_or("Internal Server Error") });
        (self.status, Json(body)).into_response()
    }
}

pub fn not_found(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::NOT_FOUND,
    }
}

pub fn forbidden(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::FORBIDDEN,
    }
}

pub fn bad_request(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::BAD_REQUEST,
    }
}

pub fn internal_error(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::INTERNAL_SERVER_ERROR,
    }
}

pub fn too_many_requests(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::TOO_MANY_REQUESTS,
    }
}

pub fn build_event(
    event_type: &str,
    payload: &serde_json::Value,
    workspace_id: Option<i32>,
) -> Event {
    Event {
        event_type: event_type.to_string(),
        payload: payload.to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
        workspace_id,
    }
}

pub type Result<T> = std::result::Result<T, AppError>;

pub async fn get_workspace_id_for_project(
    db: &crate::db::Database,
    project_id: i32,
) -> Option<i32> {
    db.get_project(project_id)
        .await
        .ok()
        .flatten()
        .map(|p| p.workspace_id)
}

pub async fn get_workspace_id_for_tab(db: &crate::db::Database, tab_id: i32) -> Option<i32> {
    db.workspace_id_for_tab(tab_id).await.ok().flatten()
}

pub async fn get_workspace_id_for_pane(db: &crate::db::Database, pane_id: i32) -> Option<i32> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    get_workspace_id_for_tab(db, pane.tab_id).await
}

/// Resolve the working directory for a project: `Project.cwd` first, then
/// `Project.base_directory`, then the workspace `base_directory`.
pub async fn resolve_project_cwd(db: &crate::db::Database, project_id: i32) -> Option<String> {
    let project = db.get_project(project_id).await.ok().flatten()?;
    if let Some(cwd) = project.cwd.filter(|c| !c.is_empty()) {
        return Some(cwd);
    }
    if let Some(base) = project.base_directory.filter(|c| !c.is_empty()) {
        return Some(base);
    }
    let workspace = db
        .get_workspace(project.workspace_id)
        .await
        .ok()
        .flatten()?;
    workspace.base_directory.filter(|b| !b.is_empty())
}

/// Resolve the working directory for a pane by following
/// pane → tab → project and falling back to the workspace base directory.
pub async fn resolve_pane_cwd(db: &crate::db::Database, pane_id: i32) -> Option<String> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let tab = db.get_tab(pane.tab_id).await.ok().flatten()?;
    resolve_project_cwd(db, tab.project_id).await
}
