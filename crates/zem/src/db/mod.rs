use anyhow::{Context, Result};
use sqlx::sqlite::{SqlitePool, SqlitePoolOptions};
use tokio::sync::broadcast;

use crate::constant::defaults::NOTIFICATION_CHANNEL_BUFFER;
use crate::types::UserRole;

pub(crate) mod status_positions;
pub(crate) mod addon;
pub(crate) mod auth;
pub(crate) mod collections;
pub(crate) mod column;
pub(crate) mod environment;
pub(crate) mod focus;
pub(crate) mod layout;
pub(crate) mod notification;
pub(crate) mod pane;
pub(crate) mod rows;
pub(crate) mod session;
pub(crate) mod settings;
pub(crate) mod tab;
pub(crate) mod task;
pub(crate) mod user;
pub(crate) mod variable;

#[derive(Clone)]
pub struct Database {
    pool: SqlitePool,
    notification_tx: broadcast::Sender<Notification>,
}

impl Database {
    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    pub async fn new(database_path: &str) -> Result<Self> {
        let url = format!("sqlite:{}?mode=rwc", database_path);
        let pool = SqlitePoolOptions::new()
            .after_connect(|conn, _meta| {
                Box::pin(async move {
                    sqlx::raw_sql("PRAGMA foreign_keys = ON")
                        .execute(conn)
                        .await?;
                    Ok(())
                })
            })
            .connect(&url)
            .await
            .context("failed to open database")?;
        let (notification_tx, _) = broadcast::channel(NOTIFICATION_CHANNEL_BUFFER);
        Ok(Self {
            pool,
            notification_tx,
        })
    }

    pub async fn migrate(&self) -> Result<()> {
        let migrator = sqlx::migrate!("./migrations");
        match migrator.run(&self.pool).await {
            Ok(_) => {}
            Err(e)
                if e.to_string()
                    .contains("previously applied but has been modified") =>
            {
                tracing::warn!("Migration checksum mismatch, updating stored checksums...");
                for migration in migrator.migrations.iter() {
                    sqlx::query("UPDATE _sqlx_migrations SET checksum = ? WHERE version = ?")
                        .bind(migration.checksum.as_ref())
                        .bind(migration.version)
                        .execute(&self.pool)
                        .await
                        .context("failed to update migration checksum")?;
                }
                migrator
                    .run(&self.pool)
                    .await
                    .context("failed to run migrations after checksum fix")?;
            }
            Err(e) => return Err(e).context("failed to run migrations"),
        }
        self.migrate_layout_documents()
            .await
            .context("failed to convert legacy layouts into documents")?;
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

    // Clean up any orphaned addon_data whose pane_id no longer exists in the panes table.
    // This can happen when panes are deleted via SQLite cascade (e.g. tab → panes cascade)
    // without the manual addon_data cleanup being triggered.
    if let Ok(deleted) = database.cleanup_orphaned_addon_data().await {
        if deleted > 0 {
            tracing::info!("Cleaned up {} orphaned addon_data rows", deleted);
        }
    }

    // Create a trigger so future pane deletions (including cascades) always clean up addon_data.
    let _ = sqlx::query(
        "CREATE TRIGGER IF NOT EXISTS addon_data_cleanup_on_pane_delete
         AFTER DELETE ON panes FOR EACH ROW
         BEGIN
             DELETE FROM addon_data WHERE pane_id = OLD.id;
         END;",
    )
    .execute(database.pool())
    .await;

    // Notifications reference their pane only through the action payload, and a
    // pane row disappears in several ways (layout save, column cascade, tab or
    // session cascade). The trigger is the one place that catches all of them,
    // so a notification about a deleted pane never outlives it.
    //
    // `action` is free-form text: `json_extract` raises "malformed JSON" on a
    // row that is not JSON, which would abort the pane delete itself, so rows
    // are only read when `json_valid`. Recreated on every open so the current
    // definition always wins.
    let _ = sqlx::query("DROP TRIGGER IF EXISTS notifications_cleanup_on_pane_delete")
        .execute(database.pool())
        .await;
    let _ = sqlx::query(
        "CREATE TRIGGER notifications_cleanup_on_pane_delete
         AFTER DELETE ON panes FOR EACH ROW
         BEGIN
             DELETE FROM notifications
              WHERE json_extract(CASE WHEN json_valid(action) THEN action END, '$.pane_id') = OLD.id;
         END;",
    )
    .execute(database.pool())
    .await;

    // Rows written before the trigger existed are swept once, at startup.
    if let Ok(deleted) = database.remove_orphaned_pane_notifications().await {
        if deleted > 0 {
            tracing::info!("Cleaned up {} orphaned pane notifications", deleted);
        }
    }

    Ok(database)
}

// ── Domain Types ──────────────────────────────────────────────────────────

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct User {
    pub uuid: String,
    pub username: String,
    pub role: UserRole,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Environment {
    pub id: i32,
    pub session_id: i32,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Notification {
    pub id: i32,
    pub title: String,
    pub body: String,
    pub level: String,
    pub source: String,
    pub scope_type: String,
    pub scope_id: Option<i32>,
    pub for_user: Option<String>,
    pub read_by: Option<String>,
    pub silent: bool,
    pub action: Option<String>,
    pub created_at: String,
}

impl Notification {
    pub fn is_for_user(&self, user_uuid: &str) -> bool {
        match &self.for_user {
            None => true,
            Some(json) => {
                let users: Vec<String> = serde_json::from_str(json).unwrap_or_default();
                users.iter().any(|u| u == user_uuid)
            }
        }
    }

    pub fn is_read_by(&self, user_uuid: &str) -> bool {
        match &self.read_by {
            None => false,
            Some(json) => {
                let reads: serde_json::Value =
                    serde_json::from_str(json).unwrap_or(serde_json::Value::Null);
                reads
                    .get(user_uuid)
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
            }
        }
    }
}

pub(crate) use rows::*;

pub use auth::{PairingCodeInfo, TailnetIdentity, TokenInfo, TokenPrincipal};
