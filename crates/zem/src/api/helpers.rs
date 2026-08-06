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

/// Resolve the project id for a pane by following pane → tab → project.
pub async fn get_project_id_for_pane(db: &crate::db::Database, pane_id: i32) -> Option<i32> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let tab = db.get_tab(pane.tab_id).await.ok().flatten()?;
    Some(tab.project_id)
}

/// Resolve the effective working directory for a project from its fields plus
/// the workspace base directory. Order: manual `cwd`, then the dynamically-set
/// `temp_cwd` (e.g. what a terminal pane last navigated to), then
/// `base_directory`, then the workspace `base_directory`. This is the single
/// source of truth for the auto working directory — clients never resolve it
/// themselves.
pub fn resolve_cwd_from_project(
    project: &crate::Project,
    workspace_base: Option<&str>,
) -> Option<String> {
    if let Some(cwd) = project.cwd.as_deref().filter(|c| !c.is_empty()) {
        return Some(cwd.to_string());
    }
    if let Some(cwd) = project.temp_cwd.as_deref().filter(|c| !c.is_empty()) {
        return Some(cwd.to_string());
    }
    if let Some(base) = project.base_directory.as_deref().filter(|c| !c.is_empty()) {
        return Some(base.to_string());
    }
    workspace_base.filter(|b| !b.is_empty()).map(|b| b.to_string())
}

/// Resolve the working directory for a project from the DB.
pub async fn resolve_project_cwd(db: &crate::db::Database, project_id: i32) -> Option<String> {
    let project = db.get_project(project_id).await.ok().flatten()?;
    let workspace = db
        .get_workspace(project.workspace_id)
        .await
        .ok()
        .flatten();
    resolve_cwd_from_project(
        &project,
        workspace.as_ref().and_then(|w| w.base_directory.as_deref()),
    )
}

/// Attach the server-resolved working directory to each project (for API
/// responses). Workspace base directories are loaded once and cached.
pub async fn attach_resolved_cwd(
    db: &crate::db::Database,
    projects: &mut [crate::Project],
) {
    let mut ws_cache: std::collections::HashMap<i32, Option<String>> =
        std::collections::HashMap::new();
    for project in projects.iter_mut() {
        let ws_base = match ws_cache.get(&project.workspace_id) {
            Some(base) => base.clone(),
            None => {
                let base = db
                    .get_workspace(project.workspace_id)
                    .await
                    .ok()
                    .flatten()
                    .and_then(|w| w.base_directory);
                ws_cache.insert(project.workspace_id, base.clone());
                base
            }
        };
        project.resolved_cwd = resolve_cwd_from_project(project, ws_base.as_deref());
    }
}

/// Attach the server-resolved working directory to a single project.
pub async fn attach_resolved_cwd_one(db: &crate::db::Database, project: &mut crate::Project) {
    attach_resolved_cwd(db, std::slice::from_mut(project)).await;
}

/// Resolve the working directory for a pane by following
/// pane → tab → project and falling back to the workspace base directory.
pub async fn resolve_pane_cwd(db: &crate::db::Database, pane_id: i32) -> Option<String> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let tab = db.get_tab(pane.tab_id).await.ok().flatten()?;
    resolve_project_cwd(db, tab.project_id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project_with(cwd: Option<&str>, temp_cwd: Option<&str>, base: Option<&str>) -> crate::Project {
        let mut p = crate::Project::new("test".to_string(), 1);
        p.cwd = cwd.map(|s| s.to_string());
        p.temp_cwd = temp_cwd.map(|s| s.to_string());
        p.base_directory = base.map(|s| s.to_string());
        p
    }

    #[test]
    fn manual_cwd_wins_over_temp_cwd() {
        let p = project_with(Some("/manual"), Some("/temp"), None);
        assert_eq!(resolve_cwd_from_project(&p, None).as_deref(), Some("/manual"));
    }

    #[test]
    fn empty_manual_cwd_falls_back_to_temp_cwd() {
        let p = project_with(Some(""), Some("/temp"), None);
        assert_eq!(resolve_cwd_from_project(&p, None).as_deref(), Some("/temp"));
    }

    #[test]
    fn missing_manual_cwd_uses_temp_cwd() {
        let p = project_with(None, Some("/temp"), None);
        assert_eq!(resolve_cwd_from_project(&p, None).as_deref(), Some("/temp"));
    }

    #[test]
    fn temp_cwd_wins_over_base_directories() {
        let p = project_with(None, Some("/temp"), Some("/base"));
        assert_eq!(resolve_cwd_from_project(&p, Some("/ws-base")).as_deref(), Some("/temp"));
    }

    #[test]
    fn falls_back_through_base_directories() {
        let p = project_with(None, None, Some("/base"));
        assert_eq!(resolve_cwd_from_project(&p, None).as_deref(), Some("/base"));
        let p2 = project_with(None, None, None);
        assert_eq!(
            resolve_cwd_from_project(&p2, Some("/ws-base")).as_deref(),
            Some("/ws-base")
        );
    }
}
