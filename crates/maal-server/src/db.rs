use anyhow::{Context, Result};
use libsql::{Builder, Connection};
use maal_common::{Pane, PaneStatus, Server, ServerStatus, Workspace};

pub struct Database {
    conn: Connection,
}

impl Database {
    pub async fn new_local(path: &str) -> Result<Self> {
        let db = Builder::new_local(path)
            .build()
            .await
            .context("failed to build local database")?;
        let conn = db.connect().context("failed to connect to local database")?;
        Ok(Self { conn })
    }

    pub async fn new_remote(url: &str, token: &str) -> Result<Self> {
        let db = Builder::new_remote(url.to_string(), token.to_string())
            .build()
            .await
            .context("failed to build remote database")?;
        let conn = db.connect().context("failed to connect to remote database")?;
        Ok(Self { conn })
    }

    pub async fn migrate(&self) -> Result<()> {
        self.conn
            .execute_batch(super::migration::MIGRATION_SQL)
            .await
            .context("failed to run migrations")?;
        Ok(())
    }

    // ── Servers ──────────────────────────────────────────────────────────

    pub async fn upsert_server(&self, server: &Server) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO servers (uuid, name, host, port, is_local, status, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                (
                    server.uuid.as_str(),
                    server.name.as_str(),
                    server.host.as_str(),
                    server.port as i64,
                    server.is_local as i64,
                    server.status.to_string().as_str(),
                    server.created_at.as_str(),
                    server.updated_at.as_str(),
                ),
            )
            .await
            .context("failed to upsert server")?;
        Ok(())
    }

    pub async fn get_server(&self, uuid: &str) -> Result<Option<Server>> {
        let mut rows = self
            .conn
            .query("SELECT * FROM servers WHERE uuid = ?1", [uuid])
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row_to_server(&row)?))
        } else {
            Ok(None)
        }
    }

    pub async fn get_server_by_name(&self, name: &str) -> Result<Option<Server>> {
        let mut rows = self
            .conn
            .query("SELECT * FROM servers WHERE name = ?1", [name])
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row_to_server(&row)?))
        } else {
            Ok(None)
        }
    }

    pub async fn list_servers(&self) -> Result<Vec<Server>> {
        let mut rows = self
            .conn
            .query("SELECT * FROM servers ORDER BY name", ())
            .await?;

        let mut servers = Vec::new();
        while let Some(row) = rows.next().await? {
            servers.push(row_to_server(&row)?);
        }
        Ok(servers)
    }

    pub async fn delete_server(&self, uuid: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM servers WHERE uuid = ?1", [uuid])
            .await?;
        Ok(())
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO workspaces (uuid, server_uuid, name, cwd, icon, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                (
                    ws.uuid.as_str(),
                    ws.server_uuid.as_str(),
                    ws.name.as_str(),
                    ws.cwd.as_deref(),
                    ws.icon.as_deref(),
                    ws.position as i64,
                    ws.created_at.as_str(),
                    ws.updated_at.as_str(),
                ),
            )
            .await?;
        Ok(())
    }

    pub async fn get_workspace(&self, uuid: &str) -> Result<Option<Workspace>> {
        let mut rows = self
            .conn
            .query("SELECT * FROM workspaces WHERE uuid = ?1", [uuid])
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row_to_workspace(&row)?))
        } else {
            Ok(None)
        }
    }

    pub async fn list_workspaces(&self, server_uuid: &str) -> Result<Vec<Workspace>> {
        let mut rows = self
            .conn
            .query(
                "SELECT * FROM workspaces WHERE server_uuid = ?1 ORDER BY position",
                [server_uuid],
            )
            .await?;

        let mut workspaces = Vec::new();
        while let Some(row) = rows.next().await? {
            workspaces.push(row_to_workspace(&row)?);
        }
        Ok(workspaces)
    }

    pub async fn delete_workspace(&self, uuid: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM workspaces WHERE uuid = ?1", [uuid])
            .await?;
        Ok(())
    }

    // ── Panes ────────────────────────────────────────────────────────────

    pub async fn upsert_pane(&self, pane: &Pane) -> Result<()> {
        let extra_json = serde_json::to_string(&pane.extra).unwrap_or_default();
        self.conn
            .execute(
                "INSERT OR REPLACE INTO panes (uuid, workspace_uuid, kind, name, icon, description, cwd, status, width, height, position, tile_index, pane_index, extra, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
                (
                    pane.uuid.as_str(),
                    pane.workspace_uuid.as_str(),
                    pane.kind.as_str(),
                    pane.name.as_str(),
                    pane.icon.as_deref(),
                    pane.description.as_deref(),
                    pane.cwd.as_deref(),
                    pane.status.to_string().as_str(),
                    pane.width,
                    pane.height,
                    pane.position as i64,
                    pane.tile_index as i64,
                    pane.pane_index as i64,
                    extra_json.as_str(),
                    pane.created_at.as_str(),
                    pane.updated_at.as_str(),
                ),
            )
            .await?;
        Ok(())
    }

    pub async fn get_pane(&self, uuid: &str) -> Result<Option<Pane>> {
        let mut rows = self
            .conn
            .query("SELECT * FROM panes WHERE uuid = ?1", [uuid])
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row_to_pane(&row)?))
        } else {
            Ok(None)
        }
    }

    pub async fn list_panes(&self, workspace_uuid: &str) -> Result<Vec<Pane>> {
        let mut rows = self
            .conn
            .query(
                "SELECT * FROM panes WHERE workspace_uuid = ?1 ORDER BY tile_index, pane_index",
                [workspace_uuid],
            )
            .await?;

        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(row_to_pane(&row)?);
        }
        Ok(panes)
    }

    pub async fn delete_pane(&self, uuid: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM panes WHERE uuid = ?1", [uuid])
            .await?;
        Ok(())
    }

    // ── Scrollback ───────────────────────────────────────────────────────

    pub async fn save_scrollback(&self, pane_uuid: &str, content: &str) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO scrollback (pane_uuid, content, updated_at)
                 VALUES (?1, ?2, datetime('now'))",
                (pane_uuid, content),
            )
            .await?;
        Ok(())
    }

    pub async fn load_scrollback(&self, pane_uuid: &str) -> Result<Option<String>> {
        let mut rows = self
            .conn
            .query(
                "SELECT content FROM scrollback WHERE pane_uuid = ?1",
                [pane_uuid],
            )
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row.get::<String>(0)?))
        } else {
            Ok(None)
        }
    }

    // ── Session ──────────────────────────────────────────────────────────

    pub async fn save_session(&self, server_uuid: &str, data: &str) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO sessions (server_uuid, data, updated_at)
                 VALUES (?1, ?2, datetime('now'))",
                (server_uuid, data),
            )
            .await?;
        Ok(())
    }

    pub async fn load_session(&self, server_uuid: &str) -> Result<Option<String>> {
        let mut rows = self
            .conn
            .query(
                "SELECT data FROM sessions WHERE server_uuid = ?1",
                [server_uuid],
            )
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row.get::<String>(0)?))
        } else {
            Ok(None)
        }
    }

    // ── Dev Tools ────────────────────────────────────────────────────────

    pub async fn list_dev_tools(&self, workspace_uuid: &str) -> Result<Vec<DevTool>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, name, version, installed, source FROM dev_tools WHERE workspace_uuid = ?1 ORDER BY name",
                [workspace_uuid],
            )
            .await?;

        let mut tools = Vec::new();
        while let Some(row) = rows.next().await? {
            tools.push(DevTool {
                uuid: row.get(0)?,
                workspace_uuid: workspace_uuid.to_string(),
                name: row.get(1)?,
                version: row.get(2)?,
                installed: row.get::<i64>(3)? != 0,
                source: row.get(4)?,
            });
        }
        Ok(tools)
    }

    pub async fn get_dev_tool(&self, workspace_uuid: &str, name: &str) -> Result<Option<DevTool>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, name, version, installed, source FROM dev_tools WHERE workspace_uuid = ?1 AND name = ?2",
                (workspace_uuid, name),
            )
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(DevTool {
                uuid: row.get(0)?,
                workspace_uuid: workspace_uuid.to_string(),
                name: row.get(1)?,
                version: row.get(2)?,
                installed: row.get::<i64>(3)? != 0,
                source: row.get(4)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub async fn add_dev_tool(&self, workspace_uuid: &str, name: &str, version: &str, installed: bool, source: &str) -> Result<DevTool> {
        let uuid = uuid::Uuid::new_v4().to_string();
        self.conn
            .execute(
                "INSERT INTO dev_tools (uuid, workspace_uuid, name, version, installed, source) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                (uuid.as_str(), workspace_uuid, name, version, installed as i64, source),
            )
            .await?;

        Ok(DevTool {
            uuid,
            workspace_uuid: workspace_uuid.to_string(),
            name: name.to_string(),
            version: version.to_string(),
            installed,
            source: source.to_string(),
        })
    }

    pub async fn update_dev_tool(&self, workspace_uuid: &str, name: &str, version: Option<&str>, installed: Option<bool>) -> Result<()> {
        if let Some(v) = version {
            self.conn
                .execute(
                    "UPDATE dev_tools SET version = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND name = ?3",
                    (v, workspace_uuid, name),
                )
                .await?;
        }
        if let Some(i) = installed {
            self.conn
                .execute(
                    "UPDATE dev_tools SET installed = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND name = ?3",
                    (i as i64, workspace_uuid, name),
                )
                .await?;
        }
        Ok(())
    }

    pub async fn remove_dev_tool(&self, workspace_uuid: &str, name: &str) -> Result<()> {
        self.conn
            .execute(
                "DELETE FROM dev_tools WHERE workspace_uuid = ?1 AND name = ?2",
                (workspace_uuid, name),
            )
            .await?;
        Ok(())
    }

    // ── Environment Variables ────────────────────────────────────────────

    pub async fn list_env_vars(&self, workspace_uuid: &str) -> Result<Vec<EnvVar>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, key, value FROM env_vars WHERE workspace_uuid = ?1 ORDER BY key",
                [workspace_uuid],
            )
            .await?;

        let mut vars = Vec::new();
        while let Some(row) = rows.next().await? {
            vars.push(EnvVar {
                uuid: row.get(0)?,
                workspace_uuid: workspace_uuid.to_string(),
                key: row.get(1)?,
                value: row.get(2)?,
            });
        }
        Ok(vars)
    }

    pub async fn get_env_var(&self, workspace_uuid: &str, key: &str) -> Result<Option<EnvVar>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, key, value FROM env_vars WHERE workspace_uuid = ?1 AND key = ?2",
                (workspace_uuid, key),
            )
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(EnvVar {
                uuid: row.get(0)?,
                workspace_uuid: workspace_uuid.to_string(),
                key: row.get(1)?,
                value: row.get(2)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub async fn set_env_var(&self, workspace_uuid: &str, key: &str, value: &str) -> Result<EnvVar> {
        let existing = self.get_env_var(workspace_uuid, key).await?;
        if let Some(var) = existing {
            self.conn
                .execute(
                    "UPDATE env_vars SET value = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND key = ?3",
                    (value, workspace_uuid, key),
                )
                .await?;
            Ok(EnvVar {
                uuid: var.uuid,
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
        } else {
            let uuid = uuid::Uuid::new_v4().to_string();
            self.conn
                .execute(
                    "INSERT INTO env_vars (uuid, workspace_uuid, key, value) VALUES (?1, ?2, ?3, ?4)",
                    (uuid.as_str(), workspace_uuid, key, value),
                )
                .await?;
            Ok(EnvVar {
                uuid,
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
        }
    }

    pub async fn remove_env_var(&self, workspace_uuid: &str, key: &str) -> Result<()> {
        self.conn
            .execute(
                "DELETE FROM env_vars WHERE workspace_uuid = ?1 AND key = ?2",
                (workspace_uuid, key),
            )
            .await?;
        Ok(())
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    pub async fn list_tasks(&self, workspace_uuid: &str) -> Result<Vec<Task>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, name, command, description, depends, cwd FROM tasks WHERE workspace_uuid = ?1 ORDER BY name",
                [workspace_uuid],
            )
            .await?;

        let mut tasks = Vec::new();
        while let Some(row) = rows.next().await? {
            let depends_str: String = row.get(4)?;
            let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
            tasks.push(Task {
                uuid: row.get(0)?,
                workspace_uuid: workspace_uuid.to_string(),
                name: row.get(1)?,
                command: row.get(2)?,
                description: row.get(3)?,
                depends,
                cwd: row.get(5)?,
            });
        }
        Ok(tasks)
    }

    pub async fn get_task(&self, workspace_uuid: &str, name: &str) -> Result<Option<Task>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, name, command, description, depends, cwd FROM tasks WHERE workspace_uuid = ?1 AND name = ?2",
                (workspace_uuid, name),
            )
            .await?;

        if let Some(row) = rows.next().await? {
            let depends_str: String = row.get(4)?;
            let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
            Ok(Some(Task {
                uuid: row.get(0)?,
                workspace_uuid: workspace_uuid.to_string(),
                name: row.get(1)?,
                command: row.get(2)?,
                description: row.get(3)?,
                depends,
                cwd: row.get(5)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub async fn add_task(&self, workspace_uuid: &str, name: &str, command: &str, description: &str, depends: &[String], cwd: Option<&str>) -> Result<Task> {
        let uuid = uuid::Uuid::new_v4().to_string();
        let depends_str = serde_json::to_string(depends)?;
        self.conn
            .execute(
                "INSERT INTO tasks (uuid, workspace_uuid, name, command, description, depends, cwd) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                (uuid.as_str(), workspace_uuid, name, command, description, depends_str.as_str(), cwd),
            )
            .await?;

        Ok(Task {
            uuid,
            workspace_uuid: workspace_uuid.to_string(),
            name: name.to_string(),
            command: command.to_string(),
            description: description.to_string(),
            depends: depends.to_vec(),
            cwd: cwd.map(|s| s.to_string()),
        })
    }

    pub async fn update_task(&self, workspace_uuid: &str, name: &str, command: Option<&str>, description: Option<&str>, depends: Option<&[String]>, cwd: Option<&str>) -> Result<()> {
        if let Some(cmd) = command {
            self.conn
                .execute(
                    "UPDATE tasks SET command = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND name = ?3",
                    (cmd, workspace_uuid, name),
                )
                .await?;
        }
        if let Some(desc) = description {
            self.conn
                .execute(
                    "UPDATE tasks SET description = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND name = ?3",
                    (desc, workspace_uuid, name),
                )
                .await?;
        }
        if let Some(deps) = depends {
            let deps_str = serde_json::to_string(deps)?;
            self.conn
                .execute(
                    "UPDATE tasks SET depends = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND name = ?3",
                    (deps_str.as_str(), workspace_uuid, name),
                )
                .await?;
        }
        if let Some(c) = cwd {
            self.conn
                .execute(
                    "UPDATE tasks SET cwd = ?1, updated_at = datetime('now') WHERE workspace_uuid = ?2 AND name = ?3",
                    (c, workspace_uuid, name),
                )
                .await?;
        }
        Ok(())
    }

    pub async fn remove_task(&self, workspace_uuid: &str, name: &str) -> Result<()> {
        self.conn
            .execute(
                "DELETE FROM tasks WHERE workspace_uuid = ?1 AND name = ?2",
                (workspace_uuid, name),
            )
            .await?;
        Ok(())
    }
}

// ── Types ──────────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct DevTool {
    pub uuid: String,
    pub workspace_uuid: String,
    pub name: String,
    pub version: String,
    pub installed: bool,
    pub source: String,
}

#[derive(Debug, Clone)]
pub struct EnvVar {
    pub uuid: String,
    pub workspace_uuid: String,
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone)]
pub struct Task {
    pub uuid: String,
    pub workspace_uuid: String,
    pub name: String,
    pub command: String,
    pub description: String,
    pub depends: Vec<String>,
    pub cwd: Option<String>,
}

// ── Terminal Snapshots ──────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct TerminalSnapshot {
    pub uuid: String,
    pub pane_uuid: String,
    pub workspace_uuid: String,
    pub name: String,
    pub screen_data: Vec<u8>,
    pub scrollback_data: Vec<u8>,
    pub cursor_row: u16,
    pub cursor_col: u16,
    pub cursor_visible: bool,
    pub cols: u16,
    pub rows: u16,
    pub cwd: Option<String>,
    pub env_vars: std::collections::HashMap<String, String>,
    pub created_at: String,
    pub metadata: serde_json::Value,
}

impl Database {
    pub async fn save_terminal_snapshot(
        &self,
        pane_uuid: &str,
        workspace_uuid: &str,
        name: &str,
        screen_data: &[u8],
        scrollback_data: &[u8],
        cursor_row: u16,
        cursor_col: u16,
        cursor_visible: bool,
        cols: u16,
        rows: u16,
        cwd: Option<&str>,
        env_vars: &std::collections::HashMap<String, String>,
    ) -> Result<TerminalSnapshot> {
        let uuid = uuid::Uuid::new_v4().to_string();
        let env_vars_str = serde_json::to_string(env_vars)?;
        let metadata_str = "{}";

        self.conn
            .execute(
                "INSERT INTO terminal_snapshots (uuid, pane_uuid, workspace_uuid, name, screen_data, scrollback_data, cursor_row, cursor_col, cursor_visible, cols, rows, cwd, env_vars, metadata) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                (
                    uuid.as_str(),
                    pane_uuid,
                    workspace_uuid,
                    name,
                    screen_data,
                    scrollback_data,
                    cursor_row as i64,
                    cursor_col as i64,
                    cursor_visible as i64,
                    cols as i64,
                    rows as i64,
                    cwd,
                    env_vars_str.as_str(),
                    metadata_str,
                ),
            )
            .await?;

        Ok(TerminalSnapshot {
            uuid,
            pane_uuid: pane_uuid.to_string(),
            workspace_uuid: workspace_uuid.to_string(),
            name: name.to_string(),
            screen_data: screen_data.to_vec(),
            scrollback_data: scrollback_data.to_vec(),
            cursor_row,
            cursor_col,
            cursor_visible,
            cols,
            rows,
            cwd: cwd.map(|s| s.to_string()),
            env_vars: env_vars.clone(),
            created_at: chrono::Utc::now().to_rfc3339(),
            metadata: serde_json::json!({}),
        })
    }

    pub async fn get_terminal_snapshot(&self, uuid: &str) -> Result<Option<TerminalSnapshot>> {
        let mut rows = self
            .conn
            .query(
                "SELECT uuid, pane_uuid, workspace_uuid, name, screen_data, scrollback_data, cursor_row, cursor_col, cursor_visible, cols, rows, cwd, env_vars, created_at, metadata FROM terminal_snapshots WHERE uuid = ?1",
                [uuid],
            )
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(Some(row_to_snapshot(&row)?))
        } else {
            Ok(None)
        }
    }

    pub async fn list_terminal_snapshots(
        &self,
        pane_uuid: Option<&str>,
        workspace_uuid: &str,
    ) -> Result<Vec<TerminalSnapshot>> {
        let query = if pane_uuid.is_some() {
            "SELECT uuid, pane_uuid, workspace_uuid, name, screen_data, scrollback_data, cursor_row, cursor_col, cursor_visible, cols, rows, cwd, env_vars, created_at, metadata FROM terminal_snapshots WHERE pane_uuid = ?1 AND workspace_uuid = ?2 ORDER BY created_at DESC"
        } else {
            "SELECT uuid, pane_uuid, workspace_uuid, name, screen_data, scrollback_data, cursor_row, cursor_col, cursor_visible, cols, rows, cwd, env_vars, created_at, metadata FROM terminal_snapshots WHERE workspace_uuid = ?1 ORDER BY created_at DESC"
        };

        let mut rows = if let Some(pane_id) = pane_uuid {
            self.conn.query(query, (pane_id, workspace_uuid)).await?
        } else {
            self.conn.query(query, [workspace_uuid]).await?
        };

        let mut snapshots = Vec::new();
        while let Some(row) = rows.next().await? {
            snapshots.push(row_to_snapshot(&row)?);
        }
        Ok(snapshots)
    }

    pub async fn delete_terminal_snapshot(&self, uuid: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM terminal_snapshots WHERE uuid = ?1", [uuid])
            .await?;
        Ok(())
    }

    pub async fn count_snapshots_for_pane(&self, pane_uuid: &str) -> Result<u32> {
        let mut rows = self
            .conn
            .query(
                "SELECT COUNT(*) FROM terminal_snapshots WHERE pane_uuid = ?1",
                [pane_uuid],
            )
            .await?;

        if let Some(row) = rows.next().await? {
            Ok(row.get::<i64>(0)? as u32)
        } else {
            Ok(0)
        }
    }

    pub async fn delete_oldest_snapshots(&self, pane_uuid: &str, count: u32) -> Result<()> {
        self.conn
            .execute(
                &format!(
                    "DELETE FROM terminal_snapshots WHERE uuid IN (SELECT uuid FROM terminal_snapshots WHERE pane_uuid = ?1 ORDER BY created_at ASC LIMIT {})",
                    count
                ),
                [pane_uuid],
            )
            .await?;
        Ok(())
    }
}

fn row_to_snapshot(row: &libsql::Row) -> Result<TerminalSnapshot> {
    let env_vars_str: String = row.get(12)?;
    let env_vars: std::collections::HashMap<String, String> =
        serde_json::from_str(&env_vars_str).unwrap_or_default();
    let metadata_str: String = row.get(14)?;
    let metadata: serde_json::Value =
        serde_json::from_str(&metadata_str).unwrap_or(serde_json::json!({}));

    Ok(TerminalSnapshot {
        uuid: row.get(0)?,
        pane_uuid: row.get(1)?,
        workspace_uuid: row.get(2)?,
        name: row.get(3)?,
        screen_data: row.get(4)?,
        scrollback_data: row.get(5)?,
        cursor_row: row.get::<i64>(6)? as u16,
        cursor_col: row.get::<i64>(7)? as u16,
        cursor_visible: row.get::<i64>(8)? != 0,
        cols: row.get::<i64>(9)? as u16,
        rows: row.get::<i64>(10)? as u16,
        cwd: row.get(11)?,
        env_vars,
        created_at: row.get(13)?,
        metadata,
    })
}

// ── Row conversion helpers ──────────────────────────────────────────────────

fn row_to_server(row: &libsql::Row) -> Result<Server> {
    let status_str: String = row.get(5)?;
    let status = match status_str.as_str() {
        "connected" => ServerStatus::Connected,
        "error" => ServerStatus::Error,
        _ => ServerStatus::Disconnected,
    };

    Ok(Server {
        uuid: row.get(0)?,
        name: row.get(1)?,
        host: row.get(2)?,
        port: row.get::<i64>(3)? as u16,
        is_local: row.get::<i64>(4)? != 0,
        status,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn row_to_workspace(row: &libsql::Row) -> Result<Workspace> {
    Ok(Workspace {
        uuid: row.get(0)?,
        server_uuid: row.get(1)?,
        name: row.get(2)?,
        cwd: row.get(3)?,
        icon: row.get(4)?,
        position: row.get::<i64>(5)? as u32,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn row_to_pane(row: &libsql::Row) -> Result<Pane> {
    let status_str: String = row.get(7)?;
    let status = match status_str.as_str() {
        "running" => PaneStatus::Running,
        "error" => PaneStatus::Error,
        "exited" => PaneStatus::Exited,
        _ => PaneStatus::Idle,
    };

    let extra_str: String = row.get(13)?;
    let extra: serde_json::Value =
        serde_json::from_str(&extra_str).unwrap_or(serde_json::Value::Object(serde_json::Map::new()));

    Ok(Pane {
        uuid: row.get(0)?,
        workspace_uuid: row.get(1)?,
        kind: row.get(2)?,
        name: row.get(3)?,
        icon: row.get(4)?,
        description: row.get(5)?,
        cwd: row.get(6)?,
        status,
        width: row.get(8)?,
        height: row.get(9)?,
        position: row.get::<i64>(10)? as u32,
        tile_index: row.get::<i64>(11)? as u32,
        pane_index: row.get::<i64>(12)? as u32,
        extra,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
    })
}
