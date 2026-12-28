use tokio::sync::broadcast;

use crate::addon_manager::AddonManager;
use crate::api::context::AppContext;
use crate::api::helpers::{attach_resolved_cwd_one, build_event};
use crate::db::Database;
use crate::types::{Event, Session};

/// Validated input for creating a session. Callers only provide user-facing
/// fields; persistence, default tab creation, resolved cwd, and events stay
/// owned by this service.
#[derive(Debug, Clone)]
pub struct NewSession {
    pub name: String,
    pub cwd: Option<String>,
    pub base_directory: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug)]
pub enum CreateSessionError {
    Invalid(String),
    Internal(anyhow::Error),
}

impl From<anyhow::Error> for CreateSessionError {
    fn from(error: anyhow::Error) -> Self {
        Self::Internal(error)
    }
}

impl std::fmt::Display for CreateSessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Invalid(message) => f.write_str(message),
            Self::Internal(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for CreateSessionError {}

/// Create a session through the same core path as the REST API: validate
/// inputs, persist the session with its initial tab and environment, resolve
/// its effective cwd, and announce creation to addons and clients.
pub async fn create_session(
    db: &Database,
    addon_manager: &AddonManager,
    event_tx: &broadcast::Sender<Event>,
    input: NewSession,
) -> std::result::Result<Session, CreateSessionError> {
    crate::api::api_types::validate_name(&input.name).map_err(CreateSessionError::Invalid)?;
    if let Some(base_directory) = &input.base_directory {
        crate::util::path::validate_session_base(base_directory, None)
            .map_err(|error| CreateSessionError::Invalid(error.to_string()))?;
    }

    let mut session = Session::new(input.name);
    session.cwd = input.cwd;
    session.base_directory = input.base_directory;
    session.icon = input.icon;
    session.color = input.color.filter(|color| !color.trim().is_empty());
    let mut session = db.upsert_session(&session).await?;
    attach_resolved_cwd_one(db, &mut session).await;

    // A new session's first tab starts on the same default engine
    // `POST /api/tab` uses; `upsert_session` creates it on the built-in
    // tiling default, so retarget it when the server default differs.
    let layout_type =
        crate::layout::host::default_layout_for_new_tab(db, addon_manager, None).await;
    if layout_type != crate::layout::LAYOUT_TYPE_TILING {
        if let Some(first_tab) = db.list_tabs(session.id).await?.into_iter().next() {
            db.set_tab_layout_type(first_tab.id, &layout_type).await?;
        }
    }

    let event_payload = serde_json::json!({ "session_id": session.id, "name": session.name });
    addon_manager
        .fire_app_event("session_created", &event_payload)
        .await;
    let _ = event_tx.send(build_event("session_created", &event_payload));

    Ok(session)
}

/// Create a session through the core service from an [`AppContext`].
pub async fn create_session_for_context(
    ctx: &AppContext,
    input: NewSession,
) -> std::result::Result<Session, CreateSessionError> {
    create_session(&ctx.db, &ctx.addon_manager, &ctx.event_tx, input).await
}

/// Validate an addon-supplied directory path for the narrow host command.
pub fn existing_absolute_directory(cwd: &str) -> std::result::Result<String, String> {
    if cwd.trim().is_empty() {
        return Err("cwd is required".to_string());
    }
    let path = std::path::Path::new(cwd);
    if !path.is_absolute() {
        return Err("cwd must be an absolute path".to_string());
    }
    let canonical = std::fs::canonicalize(path).map_err(|error| format!("invalid cwd: {error}"))?;
    if !canonical.is_dir() {
        return Err("cwd must be a directory".to_string());
    }
    Ok(canonical.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir() -> std::path::PathBuf {
        let path =
            std::env::temp_dir().join(format!("zem-test-workspace-dir-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    async fn test_db() -> (Database, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "zem-test-workspace-session-{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = crate::db::open_database(&path)
            .await
            .expect("open test database");
        (db, path)
    }

    fn cleanup(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }

    #[tokio::test]
    async fn creates_session_with_tab_resolved_cwd_and_events() {
        let (db, path) = test_db().await;
        let (app_tx, mut app_events) = broadcast::channel(8);
        let manager = AddonManager::with_event_tap(app_tx);
        let (event_tx, mut events) = broadcast::channel(8);
        let dir = test_dir();
        let cwd = dir.to_string_lossy().to_string();

        let session = create_session(
            &db,
            &manager,
            &event_tx,
            NewSession {
                name: "worktree".into(),
                cwd: Some(cwd.clone()),
                base_directory: None,
                icon: None,
                color: Some("  ".into()),
            },
        )
        .await
        .unwrap();
        assert_eq!(session.name, "worktree");
        assert_eq!(session.cwd.as_deref(), Some(cwd.as_str()));
        assert_eq!(session.resolved_cwd.as_deref(), Some(cwd.as_str()));
        assert_eq!(session.color, None);
        assert!(!db.list_tabs(session.id).await.unwrap().is_empty());

        let event = tokio::time::timeout(std::time::Duration::from_secs(2), events.recv())
            .await
            .expect("session event")
            .expect("event channel");
        assert_eq!(event.event_type, "session_created");
        let payload: serde_json::Value = serde_json::from_str(&event.payload).unwrap();
        assert_eq!(payload["session_id"].as_i64(), Some(session.id as i64));
        assert_eq!(payload["name"], "worktree");

        let app_event = tokio::time::timeout(std::time::Duration::from_secs(2), app_events.recv())
            .await
            .expect("addon event")
            .expect("addon event channel");
        assert_eq!(app_event.event_type, "session_created");

        let _ = std::fs::remove_dir_all(&dir);
        cleanup(&path);
    }

    #[tokio::test]
    async fn rejects_invalid_inputs_without_creating_a_session() {
        let (db, path) = test_db().await;
        let manager = AddonManager::empty();
        let (event_tx, _events) = broadcast::channel(8);

        let error = create_session(
            &db,
            &manager,
            &event_tx,
            NewSession {
                name: String::new(),
                cwd: None,
                base_directory: None,
                icon: None,
                color: None,
            },
        )
        .await
        .unwrap_err();
        assert!(matches!(error, CreateSessionError::Invalid(_)));
        assert!(db.list_sessions().await.unwrap().is_empty());

        cleanup(&path);
    }

    #[test]
    fn existing_absolute_directory_validates_path_shape() {
        let dir = test_dir();
        let canonical = existing_absolute_directory(dir.to_str().unwrap()).unwrap();
        assert!(std::path::Path::new(&canonical).is_absolute());
        assert!(existing_absolute_directory("").is_err());
        assert!(existing_absolute_directory("relative/path").is_err());
        let file = dir.join("file");
        std::fs::write(&file, "x").unwrap();
        assert!(existing_absolute_directory(file.to_str().unwrap()).is_err());
        assert!(existing_absolute_directory("/does/not/exist").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
