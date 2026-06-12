use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use maal_common::{Pane, PaneStatus, Server, ServerStatus, Workspace};
use sqlx::postgres::{PgPool, PgPoolOptions};
use uuid::Uuid;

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

    pub async fn upsert_server(&self, server: &Server) -> Result<()> {
        let id = Uuid::parse_str(&server.uuid).context("invalid server uuid")?;
        sqlx::query(
            "INSERT INTO servers (uuid, name, host, port, is_local, status)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT(uuid) DO UPDATE SET
             name = EXCLUDED.name, host = EXCLUDED.host, port = EXCLUDED.port,
             is_local = EXCLUDED.is_local, status = EXCLUDED.status",
        )
        .bind(id)
        .bind(&server.name)
        .bind(&server.host)
        .bind(server.port as i32)
        .bind(server.is_local)
        .bind(server.status.to_string())
        .execute(&self.pool)
        .await
        .context("failed to upsert server")?;
        Ok(())
    }

    pub async fn get_server(&self, uuid: &str) -> Result<Option<Server>> {
        let id = Uuid::parse_str(uuid).context("invalid server uuid")?;
        let row = sqlx::query_as::<_, ServerRow>("SELECT * FROM servers WHERE uuid = $1")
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

    pub async fn delete_server(&self, uuid: &str) -> Result<()> {
        let id = Uuid::parse_str(uuid).context("invalid server uuid")?;
        sqlx::query("DELETE FROM servers WHERE uuid = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<()> {
        let id = Uuid::parse_str(&ws.uuid).context("invalid workspace uuid")?;
        let server_id = Uuid::parse_str(&ws.server_uuid).context("invalid server uuid")?;
        sqlx::query(
            "INSERT INTO workspaces (uuid, server_uuid, name, cwd, icon, position)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT(uuid) DO UPDATE SET
             server_uuid = EXCLUDED.server_uuid, name = EXCLUDED.name,
             cwd = EXCLUDED.cwd, icon = EXCLUDED.icon, position = EXCLUDED.position",
        )
        .bind(id)
        .bind(server_id)
        .bind(&ws.name)
        .bind(&ws.cwd)
        .bind(&ws.icon)
        .bind(ws.position as i32)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_workspace(&self, uuid: &str) -> Result<Option<Workspace>> {
        let id = Uuid::parse_str(uuid).context("invalid workspace uuid")?;
        let row = sqlx::query_as::<_, WorkspaceRow>("SELECT * FROM workspaces WHERE uuid = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_workspace()))
    }

    pub async fn list_workspaces(&self, server_uuid: &str) -> Result<Vec<Workspace>> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let rows = sqlx::query_as::<_, WorkspaceRow>(
            "SELECT * FROM workspaces WHERE server_uuid = $1 ORDER BY position",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_workspace()).collect())
    }

    pub async fn delete_workspace(&self, uuid: &str) -> Result<()> {
        let id = Uuid::parse_str(uuid).context("invalid workspace uuid")?;
        sqlx::query("DELETE FROM workspaces WHERE uuid = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Panes ────────────────────────────────────────────────────────────

    pub async fn upsert_pane(&self, pane: &Pane) -> Result<()> {
        let id = Uuid::parse_str(&pane.uuid).context("invalid pane uuid")?;
        let ws_id = Uuid::parse_str(&pane.workspace_uuid).context("invalid workspace uuid")?;
        sqlx::query(
            "INSERT INTO panes (uuid, workspace_uuid, kind, name, icon, description, cwd, status, width, height, position, tile_index, pane_index, extra)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
             ON CONFLICT(uuid) DO UPDATE SET
             workspace_uuid = EXCLUDED.workspace_uuid, kind = EXCLUDED.kind,
             name = EXCLUDED.name, icon = EXCLUDED.icon, description = EXCLUDED.description,
             cwd = EXCLUDED.cwd, status = EXCLUDED.status, width = EXCLUDED.width,
             height = EXCLUDED.height, position = EXCLUDED.position,
             tile_index = EXCLUDED.tile_index, pane_index = EXCLUDED.pane_index,
             extra = EXCLUDED.extra",
        )
        .bind(id)
        .bind(ws_id)
        .bind(&pane.kind)
        .bind(&pane.name)
        .bind(&pane.icon)
        .bind(&pane.description)
        .bind(&pane.cwd)
        .bind(pane.status.to_string())
        .bind(pane.width)
        .bind(pane.height)
        .bind(pane.position as i32)
        .bind(pane.tile_index as i32)
        .bind(pane.pane_index as i32)
        .bind(&pane.extra)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_pane(&self, uuid: &str) -> Result<Option<Pane>> {
        let id = Uuid::parse_str(uuid).context("invalid pane uuid")?;
        let row = sqlx::query_as::<_, PaneRow>("SELECT * FROM panes WHERE uuid = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_pane()))
    }

    pub async fn list_panes(&self, workspace_uuid: &str) -> Result<Vec<Pane>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let rows = sqlx::query_as::<_, PaneRow>(
            "SELECT * FROM panes WHERE workspace_uuid = $1 ORDER BY tile_index, pane_index",
        )
        .bind(ws_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.into_pane()).collect())
    }

    pub async fn delete_pane(&self, uuid: &str) -> Result<()> {
        let id = Uuid::parse_str(uuid).context("invalid pane uuid")?;
        sqlx::query("DELETE FROM panes WHERE uuid = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Scrollback Chunks ────────────────────────────────────────────────

    pub async fn save_scrollback_chunks(&self, pane_uuid: &str, content: &[u8]) -> Result<()> {
        if content.is_empty() {
            return Ok(());
        }
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;

        // Clear existing chunks for this pane
        sqlx::query("DELETE FROM scrollback_chunks WHERE pane_uuid = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;

        // Split into 64KB chunks
        const CHUNK_SIZE: usize = 64 * 1024;
        let mut offset = 0;
        while offset < content.len() {
            let end = (offset + CHUNK_SIZE).min(content.len());
            let chunk = &content[offset..end];
            sqlx::query(
                "INSERT INTO scrollback_chunks (pane_uuid, data) VALUES ($1, $2)",
            )
            .bind(id)
            .bind(chunk)
            .execute(&self.pool)
            .await?;
            offset = end;
        }
        Ok(())
    }

    pub async fn append_scrollback_chunk(&self, pane_uuid: &str, data: &[u8]) -> Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        tracing::info!(
            "append_scrollback_chunk: pane={}, bytes={}",
            pane_uuid,
            data.len()
        );
        sqlx::query(
            "INSERT INTO scrollback_chunks (pane_uuid, data) VALUES ($1, $2)",
        )
        .bind(id)
        .bind(data)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_scrollback(&self, pane_uuid: &str) -> Result<Option<Vec<u8>>> {
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        let rows = sqlx::query_scalar::<_, Vec<u8>>(
            "SELECT data FROM scrollback_chunks WHERE pane_uuid = $1 ORDER BY seq",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;

        tracing::info!(
            "load_scrollback: pane={}, chunks={}, total_bytes={}",
            pane_uuid,
            rows.len(),
            rows.iter().map(|r| r.len()).sum::<usize>()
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

    pub async fn clear_scrollback(&self, pane_uuid: &str) -> Result<()> {
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        sqlx::query("DELETE FROM scrollback_chunks WHERE pane_uuid = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_pane_cwd(&self, pane_uuid: &str) -> Result<Option<String>> {
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        let row = sqlx::query_scalar::<_, Option<String>>(
            "SELECT cwd FROM panes WHERE uuid = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.flatten())
    }

    pub async fn set_pane_cwd(&self, pane_uuid: &str, cwd: &str) -> Result<()> {
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        sqlx::query("UPDATE panes SET cwd = $1 WHERE uuid = $2")
            .bind(cwd)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_status(&self, pane_uuid: &str, status: &str) -> Result<()> {
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        sqlx::query("UPDATE panes SET status = $1 WHERE uuid = $2")
            .bind(status)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Merge a key-value pair into the pane's extra JSONB column.
    pub async fn set_pane_extra_field(&self, pane_uuid: &str, key: &str, value: &str) -> Result<()> {
        let id = Uuid::parse_str(pane_uuid).context("invalid pane uuid")?;
        let path = format!("{{{}}}", key);
        sqlx::query("UPDATE panes SET extra = jsonb_set(extra, $1::text[], to_jsonb($2::text), true) WHERE uuid = $3")
            .bind(&path)
            .bind(value)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Session State ────────────────────────────────────────────────────

    pub async fn save_session_state(
        &self,
        server_uuid: &str,
        focused_ws: i32,
        focused_pane_uuid: Option<&str>,
    ) -> Result<()> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let pane_id = focused_pane_uuid
            .map(|s| Uuid::parse_str(s))
            .transpose()
            .context("invalid pane uuid")?;
        sqlx::query(
            "INSERT INTO session_state (server_uuid, focused_ws, focused_pane_uuid)
             VALUES ($1, $2, $3)
             ON CONFLICT(server_uuid) DO UPDATE SET
             focused_ws = EXCLUDED.focused_ws,
             focused_pane_uuid = EXCLUDED.focused_pane_uuid",
        )
        .bind(server_id)
        .bind(focused_ws)
        .bind(pane_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_session_state(
        &self,
        server_uuid: &str,
    ) -> Result<Option<(i32, Option<String>)>> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let row = sqlx::query_as::<_, SessionStateRow>(
            "SELECT focused_ws, focused_pane_uuid FROM session_state WHERE server_uuid = $1",
        )
        .bind(server_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| {
            (
                r.focused_ws,
                r.focused_pane_uuid.map(|u| u.to_string()),
            )
        }))
    }

    // ── Workspace Order ──────────────────────────────────────────────────

    pub async fn save_workspace_order(
        &self,
        server_uuid: &str,
        positions: &[(String, i32)],
    ) -> Result<()> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM workspace_order WHERE server_uuid = $1")
            .bind(server_id)
            .execute(&mut *tx)
            .await?;

        for (workspace_uuid, position) in positions {
            let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
            sqlx::query(
                "INSERT INTO workspace_order (server_uuid, workspace_uuid, position)
                 VALUES ($1, $2, $3)",
            )
            .bind(server_id)
            .bind(ws_id)
            .bind(position)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn load_workspace_order(
        &self,
        server_uuid: &str,
    ) -> Result<Vec<(String, i32)>> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let rows = sqlx::query_as::<_, WorkspaceOrderRow>(
            "SELECT workspace_uuid, position FROM workspace_order
             WHERE server_uuid = $1 ORDER BY position",
        )
        .bind(server_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| (r.workspace_uuid.to_string(), r.position))
            .collect())
    }

    // ── Session ──────────────────────────────────────────────────────────

    pub async fn save_session(&self, server_uuid: &str, data: &str) -> Result<()> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let json_data: serde_json::Value =
            serde_json::from_str(data).unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
        sqlx::query(
            "INSERT INTO sessions (server_uuid, data)
             VALUES ($1, $2)
             ON CONFLICT(server_uuid) DO UPDATE SET data = EXCLUDED.data",
        )
        .bind(server_id)
        .bind(&json_data)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_session(&self, server_uuid: &str) -> Result<Option<String>> {
        let server_id = Uuid::parse_str(server_uuid).context("invalid server uuid")?;
        let row = sqlx::query_scalar::<_, serde_json::Value>(
            "SELECT data FROM sessions WHERE server_uuid = $1",
        )
        .bind(server_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|v| v.to_string()))
    }

    // ── Dev Tools ────────────────────────────────────────────────────────

    pub async fn list_dev_tools(&self, workspace_uuid: &str) -> Result<Vec<DevTool>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let rows = sqlx::query_as::<_, DevToolRow>(
            "SELECT uuid, name, version, installed, source FROM dev_tools WHERE workspace_uuid = $1 ORDER BY name",
        )
        .bind(ws_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| r.into_dev_tool(workspace_uuid))
            .collect())
    }

    pub async fn get_dev_tool(
        &self,
        workspace_uuid: &str,
        name: &str,
    ) -> Result<Option<DevTool>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let row = sqlx::query_as::<_, DevToolRow>(
            "SELECT uuid, name, version, installed, source FROM dev_tools WHERE workspace_uuid = $1 AND name = $2",
        )
        .bind(ws_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_dev_tool(workspace_uuid)))
    }

    pub async fn add_dev_tool(
        &self,
        workspace_uuid: &str,
        name: &str,
        version: &str,
        installed: bool,
        source: &str,
    ) -> Result<DevTool> {
        let id = Uuid::new_v4();
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        sqlx::query(
            "INSERT INTO dev_tools (uuid, workspace_uuid, name, version, installed, source)
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(id)
        .bind(ws_id)
        .bind(name)
        .bind(version)
        .bind(installed)
        .bind(source)
        .execute(&self.pool)
        .await?;

        Ok(DevTool {
            uuid: id.to_string(),
            workspace_uuid: workspace_uuid.to_string(),
            name: name.to_string(),
            version: version.to_string(),
            installed,
            source: source.to_string(),
        })
    }

    pub async fn update_dev_tool(
        &self,
        workspace_uuid: &str,
        name: &str,
        version: Option<&str>,
        installed: Option<bool>,
    ) -> Result<()> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        if let Some(v) = version {
            sqlx::query(
                "UPDATE dev_tools SET version = $1 WHERE workspace_uuid = $2 AND name = $3",
            )
            .bind(v)
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        }
        if let Some(i) = installed {
            sqlx::query(
                "UPDATE dev_tools SET installed = $1 WHERE workspace_uuid = $2 AND name = $3",
            )
            .bind(i)
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        }
        Ok(())
    }

    pub async fn remove_dev_tool(&self, workspace_uuid: &str, name: &str) -> Result<()> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        sqlx::query("DELETE FROM dev_tools WHERE workspace_uuid = $1 AND name = $2")
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Environment Variables ────────────────────────────────────────────

    pub async fn list_env_vars(&self, workspace_uuid: &str) -> Result<Vec<EnvVar>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let rows = sqlx::query_as::<_, EnvVarRow>(
            "SELECT uuid, key, value FROM env_vars WHERE workspace_uuid = $1 ORDER BY key",
        )
        .bind(ws_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| r.into_env_var(workspace_uuid))
            .collect())
    }

    pub async fn get_env_var(
        &self,
        workspace_uuid: &str,
        key: &str,
    ) -> Result<Option<EnvVar>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let row = sqlx::query_as::<_, EnvVarRow>(
            "SELECT uuid, key, value FROM env_vars WHERE workspace_uuid = $1 AND key = $2",
        )
        .bind(ws_id)
        .bind(key)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_env_var(workspace_uuid)))
    }

    pub async fn set_env_var(
        &self,
        workspace_uuid: &str,
        key: &str,
        value: &str,
    ) -> Result<EnvVar> {
        let existing = self.get_env_var(workspace_uuid, key).await?;
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        if let Some(var) = existing {
            sqlx::query(
                "UPDATE env_vars SET value = $1 WHERE workspace_uuid = $2 AND key = $3",
            )
            .bind(value)
            .bind(ws_id)
            .bind(key)
            .execute(&self.pool)
            .await?;
            Ok(EnvVar {
                uuid: var.uuid,
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
        } else {
            let id = Uuid::new_v4();
            sqlx::query(
                "INSERT INTO env_vars (uuid, workspace_uuid, key, value) VALUES ($1, $2, $3, $4)",
            )
            .bind(id)
            .bind(ws_id)
            .bind(key)
            .bind(value)
            .execute(&self.pool)
            .await?;
            Ok(EnvVar {
                uuid: id.to_string(),
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
        }
    }

    pub async fn remove_env_var(&self, workspace_uuid: &str, key: &str) -> Result<()> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        sqlx::query("DELETE FROM env_vars WHERE workspace_uuid = $1 AND key = $2")
            .bind(ws_id)
            .bind(key)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    pub async fn list_tasks(&self, workspace_uuid: &str) -> Result<Vec<Task>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let rows = sqlx::query_as::<_, TaskRow>(
            "SELECT uuid, name, command, description, depends, cwd FROM tasks WHERE workspace_uuid = $1 ORDER BY name",
        )
        .bind(ws_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| r.into_task(workspace_uuid))
            .collect())
    }

    pub async fn get_task(
        &self,
        workspace_uuid: &str,
        name: &str,
    ) -> Result<Option<Task>> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let row = sqlx::query_as::<_, TaskRow>(
            "SELECT uuid, name, command, description, depends, cwd FROM tasks WHERE workspace_uuid = $1 AND name = $2",
        )
        .bind(ws_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_task(workspace_uuid)))
    }

    pub async fn add_task(
        &self,
        workspace_uuid: &str,
        name: &str,
        command: &str,
        description: &str,
        depends: &[String],
        cwd: Option<&str>,
    ) -> Result<Task> {
        let id = Uuid::new_v4();
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        let depends_json = serde_json::to_value(depends)?;
        sqlx::query(
            "INSERT INTO tasks (uuid, workspace_uuid, name, command, description, depends, cwd)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(id)
        .bind(ws_id)
        .bind(name)
        .bind(command)
        .bind(description)
        .bind(&depends_json)
        .bind(cwd)
        .execute(&self.pool)
        .await?;

        Ok(Task {
            uuid: id.to_string(),
            workspace_uuid: workspace_uuid.to_string(),
            name: name.to_string(),
            command: command.to_string(),
            description: description.to_string(),
            depends: depends.to_vec(),
            cwd: cwd.map(|s| s.to_string()),
        })
    }

    pub async fn update_task(
        &self,
        workspace_uuid: &str,
        name: &str,
        command: Option<&str>,
        description: Option<&str>,
        depends: Option<&[String]>,
        cwd: Option<&str>,
    ) -> Result<()> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        if let Some(cmd) = command {
            sqlx::query(
                "UPDATE tasks SET command = $1 WHERE workspace_uuid = $2 AND name = $3",
            )
            .bind(cmd)
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        }
        if let Some(desc) = description {
            sqlx::query(
                "UPDATE tasks SET description = $1 WHERE workspace_uuid = $2 AND name = $3",
            )
            .bind(desc)
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        }
        if let Some(deps) = depends {
            let deps_json = serde_json::to_value(deps)?;
            sqlx::query(
                "UPDATE tasks SET depends = $1 WHERE workspace_uuid = $2 AND name = $3",
            )
            .bind(&deps_json)
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        }
        if let Some(c) = cwd {
            sqlx::query(
                "UPDATE tasks SET cwd = $1 WHERE workspace_uuid = $2 AND name = $3",
            )
            .bind(c)
            .bind(ws_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        }
        Ok(())
    }

    pub async fn remove_task(&self, workspace_uuid: &str, name: &str) -> Result<()> {
        let ws_id = Uuid::parse_str(workspace_uuid).context("invalid workspace uuid")?;
        sqlx::query("DELETE FROM tasks WHERE workspace_uuid = $1 AND name = $2")
            .bind(ws_id)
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
        scope_uuid: Option<&str>,
    ) -> Result<Notification> {
        let id = Uuid::new_v4();
        let scope_id = scope_uuid
            .map(|s| Uuid::parse_str(s))
            .transpose()
            .context("invalid scope uuid")?;
        sqlx::query(
            "INSERT INTO notifications (uuid, title, body, level, source, scope_type, scope_uuid)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(id)
        .bind(title)
        .bind(body)
        .bind(level)
        .bind(source)
        .bind(scope_type)
        .bind(scope_id)
        .execute(&self.pool)
        .await?;

        let row = sqlx::query_as::<_, NotificationRow>(
            "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
             FROM notifications WHERE uuid = $1",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await?;
        Ok(row.into_notification())
    }

    pub async fn list_notifications(
        &self,
        scope_type: Option<&str>,
        scope_uuid: Option<&str>,
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let scope_id = scope_uuid
            .map(|s| Uuid::parse_str(s))
            .transpose()
            .context("invalid scope uuid")?;

        let rows = match (scope_type, scope_id, unread_only) {
            (Some(st), Some(su), Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE scope_type = $1 AND scope_uuid = $2 AND read = FALSE
                     ORDER BY created_at DESC",
                )
                .bind(st)
                .bind(su)
                .fetch_all(&self.pool)
                .await?
            }
            (Some(st), Some(su), _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE scope_type = $1 AND scope_uuid = $2
                     ORDER BY created_at DESC",
                )
                .bind(st)
                .bind(su)
                .fetch_all(&self.pool)
                .await?
            }
            (Some(st), None, Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE scope_type = $1 AND read = FALSE
                     ORDER BY created_at DESC",
                )
                .bind(st)
                .fetch_all(&self.pool)
                .await?
            }
            (Some(st), None, _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE scope_type = $1
                     ORDER BY created_at DESC",
                )
                .bind(st)
                .fetch_all(&self.pool)
                .await?
            }
            (None, Some(su), Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE scope_uuid = $1 AND read = FALSE
                     ORDER BY created_at DESC",
                )
                .bind(su)
                .fetch_all(&self.pool)
                .await?
            }
            (None, Some(su), _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE scope_uuid = $1
                     ORDER BY created_at DESC",
                )
                .bind(su)
                .fetch_all(&self.pool)
                .await?
            }
            (None, None, Some(true)) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications WHERE read = FALSE
                     ORDER BY created_at DESC",
                )
                .fetch_all(&self.pool)
                .await?
            }
            (None, None, _) => {
                sqlx::query_as::<_, NotificationRow>(
                    "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
                     FROM notifications ORDER BY created_at DESC",
                )
                .fetch_all(&self.pool)
                .await?
            }
        };
        Ok(rows.into_iter().map(|r| r.into_notification()).collect())
    }

    pub async fn get_notification(&self, id: &str) -> Result<Option<Notification>> {
        let uuid = Uuid::parse_str(id).context("invalid notification uuid")?;
        let row = sqlx::query_as::<_, NotificationRow>(
            "SELECT uuid, title, body, level, source, scope_type, scope_uuid, read, created_at
             FROM notifications WHERE uuid = $1",
        )
        .bind(uuid)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| r.into_notification()))
    }

    pub async fn mark_notification_read(&self, id: &str) -> Result<()> {
        let uuid = Uuid::parse_str(id).context("invalid notification uuid")?;
        sqlx::query("UPDATE notifications SET read = TRUE WHERE uuid = $1")
            .bind(uuid)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&self, id: &str) -> Result<()> {
        let uuid = Uuid::parse_str(id).context("invalid notification uuid")?;
        sqlx::query("DELETE FROM notifications WHERE uuid = $1")
            .bind(uuid)
            .execute(&self.pool)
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

#[derive(Debug, Clone)]
pub struct Notification {
    pub id: String,
    pub title: String,
    pub body: String,
    pub level: String,
    pub source: String,
    pub scope_type: String,
    pub scope_uuid: Option<String>,
    pub read: bool,
    pub created_at: String,
}

// ── Row types for sqlx ─────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
struct ServerRow {
    uuid: Uuid,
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
            uuid: self.uuid.to_string(),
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
    uuid: Uuid,
    server_uuid: Uuid,
    name: String,
    cwd: Option<String>,
    icon: Option<String>,
    position: i32,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl WorkspaceRow {
    fn into_workspace(self) -> Workspace {
        Workspace {
            uuid: self.uuid.to_string(),
            server_uuid: self.server_uuid.to_string(),
            name: self.name,
            cwd: self.cwd,
            icon: self.icon,
            position: self.position as u32,
            created_at: self.created_at.to_rfc3339(),
            updated_at: self.updated_at.to_rfc3339(),
        }
    }
}

#[derive(sqlx::FromRow)]
struct PaneRow {
    uuid: Uuid,
    workspace_uuid: Uuid,
    kind: String,
    name: String,
    icon: Option<String>,
    description: Option<String>,
    cwd: Option<String>,
    status: String,
    width: Option<f64>,
    height: Option<f64>,
    position: i32,
    tile_index: i32,
    pane_index: i32,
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
            uuid: self.uuid.to_string(),
            workspace_uuid: self.workspace_uuid.to_string(),
            kind: self.kind,
            name: self.name,
            icon: self.icon,
            description: self.description,
            cwd: self.cwd,
            status,
            width: self.width,
            height: self.height,
            position: self.position as u32,
            tile_index: self.tile_index as u32,
            pane_index: self.pane_index as u32,
            extra: self.extra,
            created_at: self.created_at.to_rfc3339(),
            updated_at: self.updated_at.to_rfc3339(),
        }
    }
}

#[derive(sqlx::FromRow)]
struct SessionStateRow {
    focused_ws: i32,
    focused_pane_uuid: Option<Uuid>,
}

#[derive(sqlx::FromRow)]
struct WorkspaceOrderRow {
    workspace_uuid: Uuid,
    position: i32,
}

#[derive(sqlx::FromRow)]
struct DevToolRow {
    uuid: Uuid,
    name: String,
    version: String,
    installed: bool,
    source: String,
}

impl DevToolRow {
    fn into_dev_tool(self, workspace_uuid: &str) -> DevTool {
        DevTool {
            uuid: self.uuid.to_string(),
            workspace_uuid: workspace_uuid.to_string(),
            name: self.name,
            version: self.version,
            installed: self.installed,
            source: self.source,
        }
    }
}

#[derive(sqlx::FromRow)]
struct EnvVarRow {
    uuid: Uuid,
    key: String,
    value: String,
}

impl EnvVarRow {
    fn into_env_var(self, workspace_uuid: &str) -> EnvVar {
        EnvVar {
            uuid: self.uuid.to_string(),
            workspace_uuid: workspace_uuid.to_string(),
            key: self.key,
            value: self.value,
        }
    }
}

#[derive(sqlx::FromRow)]
struct TaskRow {
    uuid: Uuid,
    name: String,
    command: String,
    description: Option<String>,
    depends: serde_json::Value,
    cwd: Option<String>,
}

impl TaskRow {
    fn into_task(self, workspace_uuid: &str) -> Task {
        let depends: Vec<String> =
            serde_json::from_value(self.depends).unwrap_or_default();
        Task {
            uuid: self.uuid.to_string(),
            workspace_uuid: workspace_uuid.to_string(),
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
    uuid: Uuid,
    title: String,
    body: String,
    level: String,
    source: String,
    scope_type: String,
    scope_uuid: Option<Uuid>,
    read: bool,
    created_at: DateTime<Utc>,
}

impl NotificationRow {
    fn into_notification(self) -> Notification {
        Notification {
            id: self.uuid.to_string(),
            title: self.title,
            body: self.body,
            level: self.level,
            source: self.source,
            scope_type: self.scope_type,
            scope_uuid: self.scope_uuid.map(|u| u.to_string()),
            read: self.read,
            created_at: self.created_at.to_rfc3339(),
        }
    }
}
