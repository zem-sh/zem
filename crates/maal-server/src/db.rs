use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use maal_common::{Pane, PaneStatus, Server, ServerStatus, Workspace};
use sqlx::postgres::{PgPool, PgPoolOptions};

pub struct Database {
    pool: PgPool,
}

impl Database {
    pub async fn new(database_url: &str) -> Result<Self> {
        let pool = PgPoolOptions::new()
            .max_connections(20)
            .connect(database_url)
            .await
            .context("failed to connect to postgres")?;
        Ok(Self { pool })
    }

    pub async fn migrate(&self) -> Result<()> {
        sqlx::migrate!()
            .run(&self.pool)
            .await
            .context("failed to run migrations")?;
        Ok(())
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    // ── Servers ──────────────────────────────────────────────────────────

    pub async fn upsert_server(&self, server: &Server) -> Result<Server> {
        let row = if server.id == 0 {
            sqlx::query_as::<_, ServerRow>(
                "INSERT INTO servers (name, host, port, is_local, status)
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING *",
            )
            .bind(&server.name)
            .bind(&server.host)
            .bind(server.port as i32)
            .bind(server.is_local)
            .bind(server.status.to_string())
            .fetch_one(&self.pool)
            .await
            .context("failed to insert server")?
        } else {
            sqlx::query_as::<_, ServerRow>(
                "UPDATE servers SET name = $1, host = $2, port = $3, is_local = $4, status = $5
                 WHERE id = $6
                 RETURNING *",
            )
            .bind(&server.name)
            .bind(&server.host)
            .bind(server.port as i32)
            .bind(server.is_local)
            .bind(server.status.to_string())
            .bind(server.id)
            .fetch_one(&self.pool)
            .await
            .context("failed to update server")?
        };
        Ok(row.into_server())
    }

    pub async fn get_server(&self, id: i32) -> Result<Option<Server>> {
        let row = sqlx::query_as::<_, ServerRow>("SELECT * FROM servers WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_server()))
    }

    pub async fn get_server_by_name(&self, name: &str) -> Result<Option<Server>> {
        let row = sqlx::query_as::<_, ServerRow>("SELECT * FROM servers WHERE name = $1")
            .bind(name)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_server()))
    }

    pub async fn list_servers(&self) -> Result<Vec<Server>> {
        let rows = sqlx::query_as::<_, ServerRow>("SELECT * FROM servers ORDER BY name")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.into_iter().map(|r| r.into_server()).collect())
    }

    pub async fn delete_server(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM servers WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<Workspace> {
        let row = if ws.id == 0 {
            sqlx::query_as::<_, WorkspaceRow>(
                "INSERT INTO workspaces (server_id, name, cwd, icon, position, focused_pane_id)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING *",
            )
            .bind(ws.server_id)
            .bind(&ws.name)
            .bind(&ws.cwd)
            .bind(&ws.icon)
            .bind(ws.position as i32)
            .bind(ws.focused_pane_id)
            .fetch_one(&self.pool)
            .await?
        } else {
            sqlx::query_as::<_, WorkspaceRow>(
                "UPDATE workspaces SET server_id = $1, name = $2, cwd = $3, icon = $4, position = $5, focused_pane_id = $6
                 WHERE id = $7
                 RETURNING *",
            )
            .bind(ws.server_id)
            .bind(&ws.name)
            .bind(&ws.cwd)
            .bind(&ws.icon)
            .bind(ws.position as i32)
            .bind(ws.focused_pane_id)
            .bind(ws.id)
            .fetch_one(&self.pool)
            .await?
        };
        Ok(row.into_workspace())
    }

    pub async fn get_workspace(&self, id: i32) -> Result<Option<Workspace>> {
        let row = sqlx::query_as::<_, WorkspaceRow>("SELECT * FROM workspaces WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_workspace()))
    }

    pub async fn list_workspaces(&self, server_id: i32) -> Result<Vec<Workspace>> {
        let rows = sqlx::query_as::<_, WorkspaceRow>(
            "SELECT * FROM workspaces WHERE server_id = $1 ORDER BY position",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_workspace()).collect())
    }

    pub async fn delete_workspace(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM workspaces WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Panes ────────────────────────────────────────────────────────────

    pub async fn upsert_pane(&self, pane: &Pane) -> Result<Pane> {
        let row = if pane.id == 0 {
            sqlx::query_as::<_, PaneRow>(
                "INSERT INTO panes (workspace_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
                 RETURNING *",
            )
            .bind(pane.workspace_id)
            .bind(&pane.kind)
            .bind(&pane.name)
            .bind(&pane.icon)
            .bind(&pane.description)
            .bind(&pane.cwd)
            .bind(pane.status.to_string())
            .bind(pane.width)
            .bind(pane.height)
            .bind(pane.position as i32)
            .bind(pane.column_idx as i32)
            .bind(pane.row_idx as i32)
            .bind(&pane.extra)
            .fetch_one(&self.pool)
            .await?
        } else {
            sqlx::query_as::<_, PaneRow>(
                "UPDATE panes SET workspace_id = $1, kind = $2, name = $3, icon = $4, description = $5,
                 cwd = $6, status = $7, width = $8, height = $9, position = $10,
                 column_idx = $11, row_idx = $12, extra = $13
                 WHERE id = $14
                 RETURNING *",
            )
            .bind(pane.workspace_id)
            .bind(&pane.kind)
            .bind(&pane.name)
            .bind(&pane.icon)
            .bind(&pane.description)
            .bind(&pane.cwd)
            .bind(pane.status.to_string())
            .bind(pane.width)
            .bind(pane.height)
            .bind(pane.position as i32)
            .bind(pane.column_idx as i32)
            .bind(pane.row_idx as i32)
            .bind(&pane.extra)
            .bind(pane.id)
            .fetch_one(&self.pool)
            .await?
        };
        Ok(row.into_pane())
    }

    pub async fn get_pane(&self, id: i32) -> Result<Option<Pane>> {
        let row = sqlx::query_as::<_, PaneRow>("SELECT * FROM panes WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_pane()))
    }

    pub async fn list_panes(&self, workspace_id: i32) -> Result<Vec<Pane>> {
        let rows = sqlx::query_as::<_, PaneRow>(
            "SELECT * FROM panes WHERE workspace_id = $1 ORDER BY column_idx, row_idx",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_pane()).collect())
    }

    pub async fn delete_pane(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM panes WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Scrollback Chunks ────────────────────────────────────────────────

    pub async fn save_scrollback_chunks(&self, pane_id: i32, content: &[u8]) -> Result<()> {
        if content.is_empty() {
            return Ok(());
        }
        sqlx::query("DELETE FROM scrollback_chunks WHERE pane_id = $1")
            .bind(pane_id)
            .execute(&self.pool)
            .await?;

        const CHUNK_SIZE: usize = 64 * 1024;
        let mut offset = 0;
        while offset < content.len() {
            let end = (offset + CHUNK_SIZE).min(content.len());
            let chunk = &content[offset..end];
            sqlx::query("INSERT INTO scrollback_chunks (pane_id, data) VALUES ($1, $2)")
                .bind(pane_id)
                .bind(chunk)
                .execute(&self.pool)
                .await?;
            offset = end;
        }
        Ok(())
    }

    pub async fn append_scrollback_chunk(&self, pane_id: i32, data: &[u8]) -> Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        tracing::info!("append_scrollback_chunk: pane={}, bytes={}", pane_id, data.len());
        sqlx::query("INSERT INTO scrollback_chunks (pane_id, data) VALUES ($1, $2)")
            .bind(pane_id)
            .bind(data)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn load_scrollback(&self, pane_id: i32) -> Result<Option<Vec<u8>>> {
        let rows = sqlx::query_scalar::<_, Vec<u8>>(
            "SELECT data FROM scrollback_chunks WHERE pane_id = $1 ORDER BY seq",
        )
        .bind(pane_id)
        .fetch_all(&self.pool)
        .await?;

        tracing::info!(
            "load_scrollback: pane={}, chunks={}, total_bytes={}",
            pane_id, rows.len(), rows.iter().map(|r| r.len()).sum::<usize>()
        );

        if rows.is_empty() {
            return Ok(None);
        }
        let total_len: usize = rows.iter().map(|r| r.len()).sum();
        let mut result = Vec::with_capacity(total_len);
        for row in rows {
            result.extend_from_slice(&row);
        }
        Ok(Some(result))
    }

    pub async fn clear_scrollback(&self, pane_id: i32) -> Result<()> {
        sqlx::query("DELETE FROM scrollback_chunks WHERE pane_id = $1")
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_pane_cwd(&self, pane_id: i32) -> Result<Option<String>> {
        let row = sqlx::query_scalar::<_, Option<String>>("SELECT cwd FROM panes WHERE id = $1")
            .bind(pane_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.flatten())
    }

    pub async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> Result<()> {
        sqlx::query("UPDATE panes SET cwd = $1 WHERE id = $2")
            .bind(cwd)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_status(&self, pane_id: i32, status: &str) -> Result<()> {
        sqlx::query("UPDATE panes SET status = $1 WHERE id = $2")
            .bind(status)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_extra_field(&self, pane_id: i32, key: &str, value: &str) -> Result<()> {
        let path = format!("{{{}}}", key);
        sqlx::query(
            "UPDATE panes SET extra = jsonb_set(extra, $1::text[], to_jsonb($2::text), true) WHERE id = $3",
        )
        .bind(&path)
        .bind(value)
        .bind(pane_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    // ── Session State ────────────────────────────────────────────────────

    pub async fn save_session_state(
        &self,
        server_id: i32,
        focused_ws: i32,
        focused_pane_id: Option<i32>,
    ) -> Result<()> {
        sqlx::query(
            "INSERT INTO session_state (server_id, focused_ws, focused_pane_id)
             VALUES ($1, $2, $3)
             ON CONFLICT(server_id) DO UPDATE SET
             focused_ws = EXCLUDED.focused_ws,
             focused_pane_id = EXCLUDED.focused_pane_id",
        )
        .bind(server_id)
        .bind(focused_ws)
        .bind(focused_pane_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_session_state(&self, server_id: i32) -> Result<Option<(i32, Option<i32>)>> {
        let row = sqlx::query_as::<_, SessionStateRow>(
            "SELECT focused_ws, focused_pane_id FROM session_state WHERE server_id = $1",
        )
        .bind(server_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| (r.focused_ws, r.focused_pane_id)))
    }

    // ── Workspace Order ──────────────────────────────────────────────────

    pub async fn save_workspace_order(
        &self,
        server_id: i32,
        positions: &[(i32, i32)],
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM workspace_order WHERE server_id = $1")
            .bind(server_id)
            .execute(&mut *tx)
            .await?;

        for (workspace_id, position) in positions {
            sqlx::query(
                "INSERT INTO workspace_order (server_id, workspace_id, position) VALUES ($1, $2, $3)",
            )
            .bind(server_id)
            .bind(workspace_id)
            .bind(position)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn load_workspace_order(&self, server_id: i32) -> Result<Vec<(i32, i32)>> {
        let rows = sqlx::query_as::<_, WorkspaceOrderRow>(
            "SELECT workspace_id, position FROM workspace_order
             WHERE server_id = $1 ORDER BY position",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| (r.workspace_id, r.position)).collect())
    }

    // ── Session ──────────────────────────────────────────────────────────

    pub async fn save_session(&self, server_id: i32, data: &str) -> Result<()> {
        let json_data: serde_json::Value =
            serde_json::from_str(data).unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
        sqlx::query(
            "INSERT INTO sessions (server_id, data)
             VALUES ($1, $2)
             ON CONFLICT(server_id) DO UPDATE SET data = EXCLUDED.data",
        )
        .bind(server_id)
        .bind(&json_data)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_session(&self, server_id: i32) -> Result<Option<String>> {
        let row = sqlx::query_scalar::<_, serde_json::Value>(
            "SELECT data FROM sessions WHERE server_id = $1",
        )
        .bind(server_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|v| v.to_string()))
    }

    // ── Dev Tools ────────────────────────────────────────────────────────

    pub async fn list_dev_tools(&self, workspace_id: i32) -> Result<Vec<DevTool>> {
        let rows = sqlx::query_as::<_, DevToolRow>(
            "SELECT id, name, version, installed, source FROM dev_tools WHERE workspace_id = $1 ORDER BY name",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_dev_tool(workspace_id)).collect())
    }

    pub async fn get_dev_tool(&self, workspace_id: i32, name: &str) -> Result<Option<DevTool>> {
        let row = sqlx::query_as::<_, DevToolRow>(
            "SELECT id, name, version, installed, source FROM dev_tools WHERE workspace_id = $1 AND name = $2",
        )
        .bind(workspace_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_dev_tool(workspace_id)))
    }

    pub async fn add_dev_tool(
        &self,
        workspace_id: i32,
        name: &str,
        version: &str,
        installed: bool,
        source: &str,
    ) -> Result<DevTool> {
        let row = sqlx::query_as::<_, DevToolRow>(
            "INSERT INTO dev_tools (workspace_id, name, version, installed, source)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, name, version, installed, source",
        )
        .bind(workspace_id)
        .bind(name)
        .bind(version)
        .bind(installed)
        .bind(source)
        .fetch_one(&self.pool)
        .await?;
        Ok(row.into_dev_tool(workspace_id))
    }

    pub async fn update_dev_tool(
        &self,
        workspace_id: i32,
        name: &str,
        version: Option<&str>,
        installed: Option<bool>,
    ) -> Result<()> {
        if let Some(v) = version {
            sqlx::query("UPDATE dev_tools SET version = $1 WHERE workspace_id = $2 AND name = $3")
                .bind(v)
                .bind(workspace_id)
                .bind(name)
                .execute(&self.pool)
                .await?;
        }
        if let Some(i) = installed {
            sqlx::query("UPDATE dev_tools SET installed = $1 WHERE workspace_id = $2 AND name = $3")
                .bind(i)
                .bind(workspace_id)
                .bind(name)
                .execute(&self.pool)
                .await?;
        }
        Ok(())
    }

    pub async fn remove_dev_tool(&self, workspace_id: i32, name: &str) -> Result<()> {
        sqlx::query("DELETE FROM dev_tools WHERE workspace_id = $1 AND name = $2")
            .bind(workspace_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Environment Variables ────────────────────────────────────────────

    pub async fn list_env_vars(&self, workspace_id: i32) -> Result<Vec<EnvVar>> {
        let rows = sqlx::query_as::<_, EnvVarRow>(
            "SELECT id, key, value FROM env_vars WHERE workspace_id = $1 ORDER BY key",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_env_var(workspace_id)).collect())
    }

    pub async fn get_env_var(&self, workspace_id: i32, key: &str) -> Result<Option<EnvVar>> {
        let row = sqlx::query_as::<_, EnvVarRow>(
            "SELECT id, key, value FROM env_vars WHERE workspace_id = $1 AND key = $2",
        )
        .bind(workspace_id)
        .bind(key)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_env_var(workspace_id)))
    }

    pub async fn set_env_var(&self, workspace_id: i32, key: &str, value: &str) -> Result<EnvVar> {
        let row = sqlx::query_as::<_, EnvVarRow>(
            "INSERT INTO env_vars (workspace_id, key, value) VALUES ($1, $2, $3)
             ON CONFLICT(workspace_id, key) DO UPDATE SET value = EXCLUDED.value
             RETURNING id, key, value",
        )
        .bind(workspace_id)
        .bind(key)
        .bind(value)
        .fetch_one(&self.pool)
        .await?;
        Ok(row.into_env_var(workspace_id))
    }

    pub async fn remove_env_var(&self, workspace_id: i32, key: &str) -> Result<()> {
        sqlx::query("DELETE FROM env_vars WHERE workspace_id = $1 AND key = $2")
            .bind(workspace_id)
            .bind(key)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    pub async fn list_tasks(&self, workspace_id: i32) -> Result<Vec<Task>> {
        let rows = sqlx::query_as::<_, TaskRow>(
            "SELECT id, name, command, description, depends, cwd FROM tasks WHERE workspace_id = $1 ORDER BY name",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_task(workspace_id)).collect())
    }

    pub async fn get_task(&self, workspace_id: i32, name: &str) -> Result<Option<Task>> {
        let row = sqlx::query_as::<_, TaskRow>(
            "SELECT id, name, command, description, depends, cwd FROM tasks WHERE workspace_id = $1 AND name = $2",
        )
        .bind(workspace_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_task(workspace_id)))
    }

    pub async fn add_task(
        &self,
        workspace_id: i32,
        name: &str,
        command: &str,
        description: &str,
        depends: &[String],
        cwd: Option<&str>,
    ) -> Result<Task> {
        let depends_json = serde_json::to_value(depends)?;
        let row = sqlx::query_as::<_, TaskRow>(
            "INSERT INTO tasks (workspace_id, name, command, description, depends, cwd)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, name, command, description, depends, cwd",
        )
        .bind(workspace_id)
        .bind(name)
        .bind(command)
        .bind(description)
        .bind(&depends_json)
        .bind(cwd)
        .fetch_one(&self.pool)
        .await?;
        Ok(row.into_task(workspace_id))
    }

    pub async fn update_task(
        &self,
        workspace_id: i32,
        name: &str,
        command: Option<&str>,
        description: Option<&str>,
        depends: Option<&[String]>,
        cwd: Option<&str>,
    ) -> Result<()> {
        if let Some(cmd) = command {
            sqlx::query("UPDATE tasks SET command = $1 WHERE workspace_id = $2 AND name = $3")
                .bind(cmd)
                .bind(workspace_id)
                .bind(name)
                .execute(&self.pool)
                .await?;
        }
        if let Some(desc) = description {
            sqlx::query("UPDATE tasks SET description = $1 WHERE workspace_id = $2 AND name = $3")
                .bind(desc)
                .bind(workspace_id)
                .bind(name)
                .execute(&self.pool)
                .await?;
        }
        if let Some(deps) = depends {
            let deps_json = serde_json::to_value(deps)?;
            sqlx::query("UPDATE tasks SET depends = $1 WHERE workspace_id = $2 AND name = $3")
                .bind(&deps_json)
                .bind(workspace_id)
                .bind(name)
                .execute(&self.pool)
                .await?;
        }
        if let Some(c) = cwd {
            sqlx::query("UPDATE tasks SET cwd = $1 WHERE workspace_id = $2 AND name = $3")
                .bind(c)
                .bind(workspace_id)
                .bind(name)
                .execute(&self.pool)
                .await?;
        }
        Ok(())
    }

    pub async fn remove_task(&self, workspace_id: i32, name: &str) -> Result<()> {
        sqlx::query("DELETE FROM tasks WHERE workspace_id = $1 AND name = $2")
            .bind(workspace_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Notifications ────────────────────────────────────────────────────

    pub async fn push_notification(
        &self,
        title: &str,
        body: &str,
        level: &str,
        source: &str,
        scope_type: &str,
        scope_id: Option<i32>,
    ) -> Result<Notification> {
        let row = sqlx::query_as::<_, NotificationRow>(
            "INSERT INTO notifications (title, body, level, source, scope_type, scope_id)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, title, body, level, source, scope_type, scope_id, read, created_at",
        )
        .bind(title)
        .bind(body)
        .bind(level)
        .bind(source)
        .bind(scope_type)
        .bind(scope_id)
        .fetch_one(&self.pool)
        .await?;
        Ok(row.into_notification())
    }

    pub async fn list_notifications(
        &self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let rows = match (scope_type, scope_id, unread_only) {
            (Some(st), Some(si), Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE scope_type = $1 AND scope_id = $2 AND read = FALSE
                     ORDER BY created_at DESC",
                )
                .bind(st).bind(si)
                .fetch_all(&self.pool).await?
            }
            (Some(st), Some(si), _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE scope_type = $1 AND scope_id = $2
                     ORDER BY created_at DESC",
                )
                .bind(st).bind(si)
                .fetch_all(&self.pool).await?
            }
            (Some(st), None, Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE scope_type = $1 AND read = FALSE
                     ORDER BY created_at DESC",
                )
                .bind(st)
                .fetch_all(&self.pool).await?
            }
            (Some(st), None, _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE scope_type = $1
                     ORDER BY created_at DESC",
                )
                .bind(st)
                .fetch_all(&self.pool).await?
            }
            (None, Some(si), Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE scope_id = $1 AND read = FALSE
                     ORDER BY created_at DESC",
                )
                .bind(si)
                .fetch_all(&self.pool).await?
            }
            (None, Some(si), _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE scope_id = $1
                     ORDER BY created_at DESC",
                )
                .bind(si)
                .fetch_all(&self.pool).await?
            }
            (None, None, Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications WHERE read = FALSE
                     ORDER BY created_at DESC",
                )
                .fetch_all(&self.pool).await?
            }
            (None, None, _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
                     FROM notifications ORDER BY created_at DESC",
                )
                .fetch_all(&self.pool).await?
            }
        };
        Ok(rows.into_iter().map(|r| r.into_notification()).collect())
    }

    pub async fn get_notification(&self, id: i32) -> Result<Option<Notification>> {
        let row = sqlx::query_as::<_, NotificationRow>(
            "SELECT id, title, body, level, source, scope_type, scope_id, read, created_at
             FROM notifications WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_notification()))
    }

    pub async fn mark_notification_read(&self, id: i32) -> Result<()> {
        sqlx::query("UPDATE notifications SET read = TRUE WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM notifications WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}

// ── Types ──────────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct DevTool {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub version: String,
    pub installed: bool,
    pub source: String,
}

#[derive(Debug, Clone)]
pub struct EnvVar {
    pub id: i32,
    pub workspace_id: i32,
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone)]
pub struct Task {
    pub id: i32,
    pub workspace_id: i32,
    pub name: String,
    pub command: String,
    pub description: String,
    pub depends: Vec<String>,
    pub cwd: Option<String>,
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

// ── Row types for sqlx ─────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
struct ServerRow {
    id: i32,
    name: String,
    host: String,
    port: i32,
    is_local: bool,
    status: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl ServerRow {
    fn into_server(self) -> Server {
        let status = match self.status.as_str() {
            "connected" => ServerStatus::Connected,
            "error" => ServerStatus::Error,
            _ => ServerStatus::Disconnected,
        };
        Server {
            id: self.id,
            name: self.name,
            host: self.host,
            port: self.port as u16,
            is_local: self.is_local,
            status,
            created_at: self.created_at.to_rfc3339(),
            updated_at: self.updated_at.to_rfc3339(),
        }
    }
}

#[derive(sqlx::FromRow)]
struct WorkspaceRow {
    id: i32,
    server_id: i32,
    name: String,
    cwd: Option<String>,
    icon: Option<String>,
    position: i32,
    focused_pane_id: Option<i32>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl WorkspaceRow {
    fn into_workspace(self) -> Workspace {
        Workspace {
            id: self.id,
            server_id: self.server_id,
            name: self.name,
            cwd: self.cwd,
            icon: self.icon,
            position: self.position as u32,
            focused_pane_id: self.focused_pane_id,
            created_at: self.created_at.to_rfc3339(),
            updated_at: self.updated_at.to_rfc3339(),
        }
    }
}

#[derive(sqlx::FromRow)]
struct PaneRow {
    id: i32,
    workspace_id: i32,
    kind: String,
    name: String,
    icon: Option<String>,
    description: Option<String>,
    cwd: Option<String>,
    status: String,
    width: Option<f64>,
    height: Option<f64>,
    position: i32,
    column_idx: i32,
    row_idx: i32,
    extra: serde_json::Value,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl PaneRow {
    fn into_pane(self) -> Pane {
        let status = match self.status.as_str() {
            "running" => PaneStatus::Running,
            "error" => PaneStatus::Error,
            "exited" => PaneStatus::Exited,
            _ => PaneStatus::Idle,
        };
        Pane {
            id: self.id,
            workspace_id: self.workspace_id,
            kind: self.kind,
            name: self.name,
            icon: self.icon,
            description: self.description,
            cwd: self.cwd,
            status,
            width: self.width,
            height: self.height,
            position: self.position as u32,
            column_idx: self.column_idx as u32,
            row_idx: self.row_idx as u32,
            extra: self.extra,
            created_at: self.created_at.to_rfc3339(),
            updated_at: self.updated_at.to_rfc3339(),
        }
    }
}

#[derive(sqlx::FromRow)]
struct SessionStateRow {
    focused_ws: i32,
    focused_pane_id: Option<i32>,
}

#[derive(sqlx::FromRow)]
struct WorkspaceOrderRow {
    workspace_id: i32,
    position: i32,
}

#[derive(sqlx::FromRow)]
struct DevToolRow {
    id: i32,
    name: String,
    version: String,
    installed: bool,
    source: String,
}

impl DevToolRow {
    fn into_dev_tool(self, workspace_id: i32) -> DevTool {
        DevTool {
            id: self.id,
            workspace_id,
            name: self.name,
            version: self.version,
            installed: self.installed,
            source: self.source,
        }
    }
}

#[derive(sqlx::FromRow)]
struct EnvVarRow {
    id: i32,
    key: String,
    value: String,
}

impl EnvVarRow {
    fn into_env_var(self, workspace_id: i32) -> EnvVar {
        EnvVar {
            id: self.id,
            workspace_id,
            key: self.key,
            value: self.value,
        }
    }
}

#[derive(sqlx::FromRow)]
struct TaskRow {
    id: i32,
    name: String,
    command: String,
    description: Option<String>,
    depends: serde_json::Value,
    cwd: Option<String>,
}

impl TaskRow {
    fn into_task(self, workspace_id: i32) -> Task {
        let depends: Vec<String> = serde_json::from_value(self.depends).unwrap_or_default();
        Task {
            id: self.id,
            workspace_id,
            name: self.name,
            command: self.command,
            description: self.description.unwrap_or_default(),
            depends,
            cwd: self.cwd,
        }
    }
}

#[derive(sqlx::FromRow)]
struct NotificationRow {
    id: i32,
    title: String,
    body: String,
    level: String,
    source: String,
    scope_type: String,
    scope_id: Option<i32>,
    read: bool,
    created_at: DateTime<Utc>,
}

impl NotificationRow {
    fn into_notification(self) -> Notification {
        Notification {
            id: self.id,
            title: self.title,
            body: self.body,
            level: self.level,
            source: self.source,
            scope_type: self.scope_type,
            scope_id: self.scope_id,
            read: self.read,
            created_at: self.created_at.to_rfc3339(),
        }
    }
}
