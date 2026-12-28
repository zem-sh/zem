use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;

use crate::types::Event;

use super::guard::GuardError;

#[derive(Debug)]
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
                error: anyhow::anyhow!("Insufficient permissions"),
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

pub fn unauthorized(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::UNAUTHORIZED,
    }
}

pub fn bad_request(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::BAD_REQUEST,
    }
}

pub fn service_unavailable(msg: impl std::fmt::Display) -> AppError {
    AppError {
        error: anyhow::anyhow!(msg.to_string()),
        status: StatusCode::SERVICE_UNAVAILABLE,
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

pub fn build_event(event_type: &str, payload: &serde_json::Value) -> Event {
    Event {
        event_type: event_type.to_string(),
        payload: payload.to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
    }
}

pub type Result<T> = std::result::Result<T, AppError>;

/// Resolve the session id for a pane by following pane → tab → session.
pub async fn get_session_id_for_pane(db: &crate::db::Database, pane_id: i32) -> Option<i32> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let tab = db.get_tab(pane.tab_id).await.ok().flatten()?;
    Some(tab.session_id)
}

/// Resolve the effective working directory for a session from its fields.
/// Order: manual `cwd`, then the dynamically-set `temp_cwd` (e.g. what a
/// terminal pane last navigated to), then `base_directory`. This is the single
/// source of truth for the auto working directory — clients never resolve it
/// themselves.
pub fn resolve_cwd_from_session(session: &crate::Session) -> Option<String> {
    if let Some(cwd) = session.cwd.as_deref().filter(|c| !c.is_empty()) {
        return Some(cwd.to_string());
    }
    if let Some(cwd) = session.temp_cwd.as_deref().filter(|c| !c.is_empty()) {
        return Some(cwd.to_string());
    }
    if let Some(base) = session.base_directory.as_deref().filter(|c| !c.is_empty()) {
        return Some(base.to_string());
    }
    None
}

/// Resolve the working directory for a session from the DB.
pub async fn resolve_session_cwd(db: &crate::db::Database, session_id: i32) -> Option<String> {
    let session = db.get_session(session_id).await.ok().flatten()?;
    resolve_cwd_from_session(&session)
}

/// Attach the server-resolved working directory to each session (for API
/// responses).
pub async fn attach_resolved_cwd(db: &crate::db::Database, sessions: &mut [crate::Session]) {
    for session in sessions.iter_mut() {
        session.resolved_cwd = resolve_cwd_from_session(session);
    }
}

/// Attach the server-resolved working directory to a single session.
pub async fn attach_resolved_cwd_one(db: &crate::db::Database, session: &mut crate::Session) {
    session.resolved_cwd = resolve_cwd_from_session(session);
}

/// Resolve the working directory for a tab: its own cwd when set, otherwise
/// the session's resolved cwd.
pub async fn resolve_tab_cwd(db: &crate::db::Database, tab: &crate::Tab) -> Option<String> {
    if let Some(cwd) = tab.cwd.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
        return Some(cwd.to_string());
    }
    resolve_session_cwd(db, tab.session_id).await
}

/// Resolve the working directory for a pane by following
/// pane → tab (own cwd or session).
pub async fn resolve_pane_cwd(db: &crate::db::Database, pane_id: i32) -> Option<String> {
    let pane = db.get_pane(pane_id).await.ok().flatten()?;
    let tab = db.get_tab(pane.tab_id).await.ok().flatten()?;
    resolve_tab_cwd(db, &tab).await
}

/// Resolve the active directory for a session's focused tab: the focused
/// tab's own cwd when set, otherwise the session's resolved cwd. Addon status
/// items and the file watcher follow this directory.
pub async fn resolve_focused_tab_cwd(
    db: &crate::db::Database,
    session_id: i32,
) -> Option<String> {
    let session = db.get_session(session_id).await.ok().flatten()?;
    if let Some(tab_id) = session.focused_tab_id {
        if let Some(tab) = db.get_tab(tab_id).await.ok().flatten() {
            return resolve_tab_cwd(db, &tab).await;
        }
    }
    resolve_cwd_from_session(&session)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session_with(
        cwd: Option<&str>,
        temp_cwd: Option<&str>,
        base: Option<&str>,
    ) -> crate::Session {
        let mut p = crate::Session::new("test".to_string());
        p.cwd = cwd.map(|s| s.to_string());
        p.temp_cwd = temp_cwd.map(|s| s.to_string());
        p.base_directory = base.map(|s| s.to_string());
        p
    }

    #[test]
    fn manual_cwd_wins_over_temp_cwd() {
        let p = session_with(Some("/manual"), Some("/temp"), None);
        assert_eq!(resolve_cwd_from_session(&p).as_deref(), Some("/manual"));
    }

    #[test]
    fn empty_manual_cwd_falls_back_to_temp_cwd() {
        let p = session_with(Some(""), Some("/temp"), None);
        assert_eq!(resolve_cwd_from_session(&p).as_deref(), Some("/temp"));
    }

    #[test]
    fn missing_manual_cwd_uses_temp_cwd() {
        let p = session_with(None, Some("/temp"), None);
        assert_eq!(resolve_cwd_from_session(&p).as_deref(), Some("/temp"));
    }

    #[test]
    fn temp_cwd_wins_over_base_directory() {
        let p = session_with(None, Some("/temp"), Some("/base"));
        assert_eq!(resolve_cwd_from_session(&p).as_deref(), Some("/temp"));
    }

    #[test]
    fn falls_back_to_base_directory() {
        let p = session_with(None, None, Some("/base"));
        assert_eq!(resolve_cwd_from_session(&p).as_deref(), Some("/base"));
        let p2 = session_with(None, None, None);
        assert_eq!(resolve_cwd_from_session(&p2), None);
    }
}
