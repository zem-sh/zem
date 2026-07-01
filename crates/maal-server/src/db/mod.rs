use anyhow::{Context, Result};
use maal_common::types::Tab;
use maal_common::{Env, Pane, PaneStatus, Task, Workspace};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

use crate::constant::defaults::NOTIFICATION_CHANNEL_BUFFER;
use crate::util::json::parse_json_or_default;
use crate::util::row::{row_int, row_optional_int, row_optional_text, row_text, row_uint};

pub(crate) mod env;
pub(crate) mod environment;
pub(crate) mod notification;
pub(crate) mod pane;
pub(crate) mod tab;
pub(crate) mod task;
pub(crate) mod user;
pub(crate) mod workspace;

pub struct Database {
    db: turso::Database,
    notification_tx: broadcast::Sender<Notification>,
}

impl Database {
    pub fn connect(&self) -> Result<turso::Connection> {
        Ok(self.db.connect()?)
    }

    pub async fn new(database_path: &str) -> Result<Self> {
        let db = turso::Builder::new_local(database_path)
            .build()
            .await
            .context("failed to create turso database")?;
        let conn = db.connect()?;
        conn.execute_batch("PRAGMA foreign_keys = ON").await?;
        let (notification_tx, _) = broadcast::channel(NOTIFICATION_CHANNEL_BUFFER);
        Ok(Self {
            db,
            notification_tx,
        })
    }

    pub async fn migrate(&self) -> Result<()> {
        let conn = self.db.connect()?;
        let migration_sql = include_str!("../../migrations/001_init.sql");
        conn.execute_batch(migration_sql)
            .await
            .context("failed to run migrations")?;
        Ok(())
    }
}

pub async fn open_database(database_path: &std::path::Path) -> Result<Database> {
    let db_path = database_path.to_string_lossy().into_owned();

    let database = Database::new(db_path.as_str())
        .await
        .context("failed to open database")?;

    database
        .migrate()
        .await
        .context("failed to run database migrations")?;

    Ok(database)
}

// ── Domain Types ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub uuid: String,
    pub username: String,
    pub focused_workspace_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct Environment {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct Notification {
    pub id: i32,
    pub title: String,
    pub body: String,
    pub level: String,
    pub source: String,
    pub scope_type: String,
    pub scope_id: Option<i32>,
    pub read: bool,
    pub created_at: String,
}

// ── Row extraction helpers ────────────────────────────────────────────────

pub(crate) fn workspace_from_row(row: turso::Row) -> Result<Workspace> {
    Ok(Workspace {
        id: row_int(&row, 0)?,
        name: row_text(&row, 1)?,
        cwd: row_optional_text(&row, 2)?,
        icon: row_optional_text(&row, 3)?,
        position: row_uint(&row, 4)?,
        pinned: row.get_value(5)?.as_integer().map(|v| *v != 0).unwrap_or(false),
        active_environment_id: row_optional_int(&row, 8)?,
        created_at: row_text(&row, 6)?,
        updated_at: row_text(&row, 7)?,
    })
}

pub(crate) fn environment_from_row(row: turso::Row) -> Result<Environment> {
    Ok(Environment {
        id: row_int(&row, 0)?,
        workspace_id: row_int(&row, 1)?,
        name: row_text(&row, 2)?,
        created_at: row_text(&row, 3)?,
        updated_at: row_text(&row, 4)?,
    })
}

pub(crate) fn env_from_row(row: turso::Row) -> Result<Env> {
    Ok(Env {
        key: row_text(&row, 0)?,
        value: row_text(&row, 1)?,
        environment: row_text(&row, 2)?,
        created_at: row_text(&row, 3)?,
        updated_at: row_text(&row, 4)?,
    })
}

pub(crate) fn task_from_row(row: turso::Row) -> Result<Task> {
    let depends_str = row_text(&row, 3)?;
    let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
    Ok(Task {
        name: row_text(&row, 0)?,
        command: row_text(&row, 1)?,
        description: row_text(&row, 2)?,
        depends,
    })
}

pub(crate) fn tab_from_row(row: turso::Row) -> Result<Tab> {
    Ok(Tab {
        id: row_int(&row, 0)?,
        workspace_id: row_int(&row, 1)?,
        name: row_text(&row, 2)?,
        icon: row_optional_text(&row, 3)?,
        position: row_uint(&row, 4)?,
        pinned: row.get_value(5)?.as_integer().map(|v| *v != 0).unwrap_or(false),
        created_at: row_text(&row, 6)?,
        updated_at: row_text(&row, 7)?,
    })
}

pub(crate) fn pane_from_row(row: turso::Row) -> Result<Pane> {
    let status_str = row_text(&row, 7)?;
    let status = match status_str.as_str() {
        "running" => PaneStatus::Running,
        "error" => PaneStatus::Error,
        "success" => PaneStatus::Success,
        _ => PaneStatus::Idle,
    };
    let extra_str = row_text(&row, 13)?;
    let extra = parse_json_or_default(&extra_str);
    Ok(Pane {
        id: row_int(&row, 0)?,
        tab_id: row_int(&row, 1)?,
        kind: row_text(&row, 2)?,
        name: row_text(&row, 3)?,
        icon: row_optional_text(&row, 4)?,
        description: row_optional_text(&row, 5)?,
        cwd: row_optional_text(&row, 6)?,
        status,
        width: row.get_value(8)?.as_real().copied().or_else(|| {
            row.get_value(8)
                .ok()
                .and_then(|v| v.as_integer().map(|i| *i as f64))
        }),
        height: row.get_value(9)?.as_real().copied().or_else(|| {
            row.get_value(9)
                .ok()
                .and_then(|v| v.as_integer().map(|i| *i as f64))
        }),
        position: row_uint(&row, 10)?,
        column_idx: row_uint(&row, 11)?,
        row_idx: row_uint(&row, 12)?,
        extra,
        collection: row_optional_text(&row, 14)?,
        created_at: row_text(&row, 15)?,
        updated_at: row_text(&row, 16)?,
    })
}

pub(crate) fn notification_from_row(row: turso::Row) -> Result<Notification> {
    Ok(Notification {
        id: row_int(&row, 0)?,
        title: row_text(&row, 1)?,
        body: row_text(&row, 2)?,
        level: row_text(&row, 3)?,
        source: row_text(&row, 4)?,
        scope_type: row_text(&row, 5)?,
        scope_id: row_optional_int(&row, 6)?,
        read: row
            .get_value(7)?
            .as_integer()
            .map(|v| *v != 0)
            .unwrap_or(false),
        created_at: row_text(&row, 8)?,
    })
}
