use std::sync::Arc;

use tokio::sync::broadcast;

use crate::addon_manager::AddonManager;
use crate::api::context::AppContext;
use crate::api::helpers::{attach_resolved_cwd_one, build_event};
use crate::db::Database;
use crate::types::{Event, Session, Tab};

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

/// Validated input for creating a tab in an existing session. Persistence,
/// default-layout selection, optional initial pane creation, and events stay
/// owned by this service.
#[derive(Debug, Clone)]
pub struct NewTab {
    pub session_id: i32,
    pub name: String,
    /// Optional tab working directory (absolute, existing). When set, panes in
    /// the tab resolve their cwd from it instead of the session's cwd.
    pub cwd: Option<String>,
    /// Optional qualified pane kind (`<addon id>:<pane>`) to open in the tab.
    pub pane_kind: Option<String>,
}

/// Create a tab through the same core path as `POST /api/tab`, optionally with
/// a tab working directory and an initial pane. Returns the tab and the
/// created pane's id (if any).
pub async fn create_tab(
    ctx: &Arc<AppContext>,
    input: NewTab,
) -> std::result::Result<(Tab, Option<i32>), String> {
    if input.session_id <= 0 {
        return Err("session_id must be positive".to_string());
    }
    let session = ctx
        .db
        .get_session(input.session_id)
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Session not found".to_string())?;

    let name = input.name.trim();
    let name = if name.is_empty() { "Tab" } else { name };
    crate::api::api_types::validate_name(name)?;

    let cwd = match input.cwd.as_deref() {
        Some(cwd) if !cwd.trim().is_empty() => Some(existing_absolute_directory(cwd)?),
        _ => None,
    };
    let pane_kind = input
        .pane_kind
        .as_deref()
        .map(str::trim)
        .filter(|kind| !kind.is_empty());
    if let Some(kind) = pane_kind {
        if !ctx.addon_manager.has_pane_id(kind) {
            return Err(format!("unknown pane id '{}'", kind));
        }
    }

    let layout_type = crate::layout::host::default_layout_for_new_tab(
        &ctx.db,
        &ctx.addon_manager,
        session.default_layout_type.as_deref(),
    )
    .await;
    let tab = ctx
        .db
        .create_tab_with_layout(session.id, name, None, &layout_type)
        .await
        .map_err(|error| error.to_string())?;
    if let Some(cwd) = &cwd {
        ctx.db
            .set_tab_cwd(tab.id, Some(cwd))
            .await
            .map_err(|error| error.to_string())?;
    }
    let tab = ctx
        .db
        .get_tab(tab.id)
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "tab not found".to_string())?;

    let mut pane_id = None;
    if let Some(kind) = pane_kind {
        let snapshot = crate::api::layout::create_pane_engine(
            ctx,
            tab.id,
            kind,
            "",
            serde_json::json!({}),
            serde_json::json!({}),
        )
        .await
        .map_err(|error| error.error.to_string())?;
        pane_id = snapshot.focused_pane_id;
    }

    let event_payload =
        serde_json::json!({ "tab_id": tab.id, "session_id": tab.session_id, "name": tab.name });
    ctx.addon_manager
        .fire_app_event("tab_created", &event_payload)
        .await;
    let _ = ctx.event_tx.send(build_event("tab_created", &event_payload));

    // The new tab is the session's focused tab; if that session is focused,
    // addon status items and the file watcher must follow its cwd.
    if ctx.get_focused_session_id().await == Some(tab.session_id) {
        ctx.activate_tab_cwd(tab.session_id).await;
    }

    Ok((tab, pane_id))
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
