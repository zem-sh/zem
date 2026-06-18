use std::sync::Arc;

use anyhow::{Context, Result};
use maal_common::pane_addon::PaneDb;
use maal_common::{Env, Pane, PaneStatus, Task, Workspace};
use maal_common::types::Tab;
use tokio::sync::broadcast;

pub struct Database {
    db: turso::Database,
    notification_tx: broadcast::Sender<Notification>,
}

impl Database {
    pub async fn new(database_path: &str) -> Result<Self> {
        let db = turso::Builder::new_local(database_path)
            .build()
            .await
            .context("failed to create turso database")?;
        let conn = db.connect()?;
        conn.execute_batch("PRAGMA foreign_keys = ON").await?;
        let (notification_tx, _) = broadcast::channel(64);
        Ok(Self {
            db,
            notification_tx,
        })
    }

    pub async fn migrate(&self) -> Result<()> {
        let conn = self.db.connect()?;
        let migration_sql = include_str!("../migrations/001_init.sql");
        conn.execute_batch(migration_sql)
            .await
            .context("failed to run migrations")?;
        Ok(())
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<Workspace> {
        let conn = self.db.connect()?;
        if ws.id == 0 {
            conn.execute(
                "INSERT INTO workspaces (name, cwd, icon, position) VALUES (?1, ?2, ?3, ?4)",
                (ws.name.as_str(), ws.cwd.as_deref(), ws.icon.as_deref(), ws.position as i32),
            )
            .await?;
            let id = conn.last_insert_rowid() as i32;
            // Create default "development" environment
            conn.execute(
                "INSERT INTO environments (workspace_id, name) VALUES (?1, 'development')",
                [id],
            )
            .await?;
            // Create default "Terminal" tab
            conn.execute(
                "INSERT INTO tabs (workspace_id, name, position) VALUES (?1, 'Terminal', 0)",
                [id],
            )
            .await?;
            Ok(self.get_workspace(id).await?.unwrap())
        } else {
            conn.execute(
                "UPDATE workspaces SET name = ?1, cwd = ?2, icon = ?3, position = ?4 WHERE id = ?5",
                (ws.name.as_str(), ws.cwd.as_deref(), ws.icon.as_deref(), ws.position as i32, ws.id),
            )
            .await?;
            Ok(self.get_workspace(ws.id).await?.unwrap())
        }
    }

    pub async fn get_workspace(&self, id: i32) -> Result<Option<Workspace>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, name, cwd, icon, position, created_at, updated_at FROM workspaces WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(workspace_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_workspaces(&self) -> Result<Vec<Workspace>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, name, cwd, icon, position, created_at, updated_at FROM workspaces ORDER BY position", ()).await?;
        let mut workspaces = Vec::new();
        while let Some(row) = rows.next().await? {
            workspaces.push(workspace_from_row(row)?);
        }
        Ok(workspaces)
    }

    pub async fn delete_workspace(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM workspaces WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    // ── Environments ─────────────────────────────────────────────────────

    pub async fn list_environments(&self, workspace_id: i32) -> Result<Vec<Environment>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 ORDER BY name",
            [workspace_id],
        ).await?;
        let mut envs = Vec::new();
        while let Some(row) = rows.next().await? {
            envs.push(environment_from_row(row)?);
        }
        Ok(envs)
    }

    pub async fn create_environment(&self, workspace_id: i32, name: &str) -> Result<Environment> {
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO environments (workspace_id, name) VALUES (?1, ?2)",
            (workspace_id, name),
        )
        .await?;
        let id = conn.last_insert_rowid() as i32;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE id = ?1",
            [id],
        ).await?;
        let row = rows.next().await?.context("failed to fetch created environment")?;
        Ok(environment_from_row(row)?)
    }

    pub async fn delete_environment(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM environments WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn get_or_create_default_env(&self, workspace_id: i32) -> Result<Environment> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 AND name = 'development'",
            [workspace_id],
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(environment_from_row(row)?),
            None => {
                self.create_environment(workspace_id, "development").await
            }
        }
    }

    pub async fn get_environment_by_name(&self, workspace_id: i32, name: &str) -> Result<Option<Environment>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 AND name = ?2",
            (workspace_id, name),
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(environment_from_row(row)?)),
            None => Ok(None),
        }
    }

    // ── Tabs ─────────────────────────────────────────────────────────────

    pub async fn list_tabs(&self, workspace_id: i32) -> Result<Vec<Tab>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, icon, position, created_at, updated_at FROM tabs WHERE workspace_id = ?1 ORDER BY position",
            [workspace_id],
        ).await?;
        let mut tabs = Vec::new();
        while let Some(row) = rows.next().await? {
            tabs.push(tab_from_row(row)?);
        }
        Ok(tabs)
    }

    pub async fn get_tab(&self, id: i32) -> Result<Option<Tab>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, icon, position, created_at, updated_at FROM tabs WHERE id = ?1",
            [id],
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(tab_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn create_tab(&self, workspace_id: i32, name: &str, icon: Option<&str>) -> Result<Tab> {
        let conn = self.db.connect()?;
        let max_pos: i32 = {
            let mut rows = conn.query(
                "SELECT COALESCE(MAX(position), 0) FROM tabs WHERE workspace_id = ?1",
                [workspace_id],
            ).await?;
            if let Some(row) = rows.next().await? {
                row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32
            } else {
                0
            }
        };
        conn.execute(
            "INSERT INTO tabs (workspace_id, name, icon, position) VALUES (?1, ?2, ?3, ?4)",
            (workspace_id, name, icon, max_pos + 1),
        ).await?;
        let id = conn.last_insert_rowid() as i32;
        Ok(self.get_tab(id).await?.unwrap())
    }

    pub async fn update_tab(&self, id: i32, name: Option<&str>, icon: Option<&str>, position: Option<u32>) -> Result<Tab> {
        let existing = self.get_tab(id).await?.ok_or_else(|| anyhow::anyhow!("tab not found"))?;
        let conn = self.db.connect()?;
        let new_name = name.unwrap_or(&existing.name);
        let new_icon = if icon.is_some() { icon } else { existing.icon.as_deref() };
        let new_position = position.unwrap_or(existing.position);
        conn.execute(
            "UPDATE tabs SET name = ?1, icon = ?2, position = ?3 WHERE id = ?4",
            (new_name, new_icon, new_position as i32, id),
        ).await?;
        Ok(self.get_tab(id).await?.unwrap())
    }

    pub async fn delete_tab(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM tabs WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn get_or_create_default_tab(&self, workspace_id: i32) -> Result<Tab> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, icon, position, created_at, updated_at FROM tabs WHERE workspace_id = ?1 ORDER BY position LIMIT 1",
            [workspace_id],
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(tab_from_row(row)?),
            None => self.create_tab(workspace_id, "Terminal", None).await,
        }
    }

    // ── Env ──────────────────────────────────────────────────────────────

    pub async fn list_env(&self, workspace_id: i32, environment: &str) -> Result<Vec<Env>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT e.key, e.value, en.name, e.created_at, e.updated_at FROM env e JOIN environments en ON e.environment_id = en.id WHERE en.workspace_id = ?1 AND en.name = ?2 ORDER BY e.key",
            (workspace_id, environment),
        ).await?;
        let mut vars = Vec::new();
        while let Some(row) = rows.next().await? {
            vars.push(env_from_row(row)?);
        }
        Ok(vars)
    }

    pub async fn get_env(&self, workspace_id: i32, environment: &str, key: &str) -> Result<Option<Env>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT e.key, e.value, en.name, e.created_at, e.updated_at FROM env e JOIN environments en ON e.environment_id = en.id WHERE en.workspace_id = ?1 AND en.name = ?2 AND e.key = ?3",
            (workspace_id, environment, key),
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(env_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn set_env(&self, workspace_id: i32, environment: &str, key: &str, value: &str) -> Result<Env> {
        let env_record = self.get_or_create_default_env(workspace_id).await?;
        let env_id = if environment == "development" {
            env_record.id
        } else {
            match self.get_environment_by_name(workspace_id, environment).await? {
                Some(e) => e.id,
                None => self.create_environment(workspace_id, environment).await?.id,
            }
        };
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO env (environment_id, key, value) VALUES (?1, ?2, ?3) ON CONFLICT(environment_id, key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')",
            (env_id, key, value),
        )
        .await?;
        // Fetch the actual row to get correct timestamps
        let result = self.get_env(workspace_id, environment, key).await?;
        Ok(result.unwrap_or(Env {
            key: key.to_string(),
            value: value.to_string(),
            environment: environment.to_string(),
            created_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
        }))
    }

    pub async fn remove_env(&self, workspace_id: i32, environment: &str, key: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "DELETE FROM env WHERE environment_id = (SELECT id FROM environments WHERE workspace_id = ?1 AND name = ?2) AND key = ?3",
            (workspace_id, environment, key),
        )
        .await?;
        Ok(())
    }

    pub async fn resolve_env(&self, workspace_id: i32, environment: &str) -> Result<std::collections::HashMap<String, String>> {
        let vars = self.list_env(workspace_id, environment).await?;
        let map = vars.into_iter().map(|v| (v.key, v.value)).collect();
        Ok(map)
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    pub async fn list_tasks(&self, workspace_id: i32) -> Result<Vec<Task>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT name, command, description, depends FROM tasks WHERE workspace_id = ?1 ORDER BY name",
            [workspace_id],
        ).await?;
        let mut tasks = Vec::new();
        while let Some(row) = rows.next().await? {
            tasks.push(task_from_row(row)?);
        }
        Ok(tasks)
    }

    pub async fn get_task(&self, workspace_id: i32, name: &str) -> Result<Option<Task>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT name, command, description, depends FROM tasks WHERE workspace_id = ?1 AND name = ?2",
            (workspace_id, name),
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(task_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn upsert_task(
        &self,
        workspace_id: i32,
        name: &str,
        command: &str,
        description: &str,
        depends: &[String],
    ) -> Result<Task> {
        let depends_json = serde_json::to_string(depends)?;
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO tasks (workspace_id, name, command, description, depends) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(workspace_id, name) DO UPDATE SET command = excluded.command, description = excluded.description, depends = excluded.depends",
            (workspace_id, name, command, description, depends_json.as_str()),
        )
        .await?;
        self.get_task(workspace_id, name).await?.context("task not found after upsert")
    }

    pub async fn remove_task(&self, workspace_id: i32, name: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "DELETE FROM tasks WHERE workspace_id = ?1 AND name = ?2",
            (workspace_id, name),
        )
        .await?;
        Ok(())
    }

    pub async fn get_task_cwd(&self, workspace_id: i32) -> Result<Option<String>> {
        let ws = self.get_workspace(workspace_id).await?;
        Ok(ws.and_then(|w| w.cwd))
    }

    // ── Panes ────────────────────────────────────────────────────────────

    pub async fn upsert_pane(&self, pane: &Pane) -> Result<Pane> {
        let conn = self.db.connect()?;
        let extra_str = pane.extra.to_string();
        if pane.id == 0 {
            conn.execute(
                "INSERT INTO panes (tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                (pane.tab_id, pane.kind.as_str(), pane.name.as_str(), pane.icon.as_deref(), pane.description.as_deref(), pane.cwd.as_deref(), pane.status.to_string().as_str(), pane.width, pane.height, pane.position as i32, pane.column_idx as i32, pane.row_idx as i32, extra_str.as_str()),
            ).await?;
            let id = conn.last_insert_rowid() as i32;
            Ok(self.get_pane(id).await?.unwrap())
        } else {
            conn.execute(
                "UPDATE panes SET tab_id = ?1, kind = ?2, name = ?3, icon = ?4, description = ?5, cwd = ?6, status = ?7, width = ?8, height = ?9, position = ?10, column_idx = ?11, row_idx = ?12, extra = ?13 WHERE id = ?14",
                (pane.tab_id, pane.kind.as_str(), pane.name.as_str(), pane.icon.as_deref(), pane.description.as_deref(), pane.cwd.as_deref(), pane.status.to_string().as_str(), pane.width, pane.height, pane.position as i32, pane.column_idx as i32, pane.row_idx as i32, extra_str.as_str(), pane.id),
            ).await?;
            Ok(self.get_pane(pane.id).await?.unwrap())
        }
    }

    pub async fn get_pane(&self, id: i32) -> Result<Option<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, created_at, updated_at FROM panes WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(pane_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_panes(&self, workspace_id: i32) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status, p.width, p.height, p.position, p.column_idx, p.row_idx, p.extra, p.created_at, p.updated_at FROM panes p JOIN tabs t ON p.tab_id = t.id WHERE t.workspace_id = ?1 ORDER BY p.column_idx, p.row_idx", [workspace_id]).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn list_panes_by_tab(&self, tab_id: i32) -> Result<Vec<Pane>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, column_idx, row_idx, extra, created_at, updated_at FROM panes WHERE tab_id = ?1 ORDER BY column_idx, row_idx", [tab_id]).await?;
        let mut panes = Vec::new();
        while let Some(row) = rows.next().await? {
            panes.push(pane_from_row(row)?);
        }
        Ok(panes)
    }

    pub async fn delete_pane(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM panes WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    // ── Pane Data ───────────────────────────────────────────────────────

    pub async fn append_pane_data(&self, pane_id: i32, kind: &str, data: &[u8]) -> Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO pane_data (pane_id, kind, data) VALUES (?1, ?2, ?3)",
            (pane_id, kind, data),
        )
        .await?;
        Ok(())
    }

    pub async fn load_pane_data(&self, pane_id: i32, kind: &str) -> Result<Option<Vec<u8>>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query(
                "SELECT data FROM pane_data WHERE pane_id = ?1 AND kind = ?2 ORDER BY seq",
                (pane_id, kind),
            )
            .await?;
        let mut chunks: Vec<Vec<u8>> = Vec::new();
        while let Some(row) = rows.next().await? {
            let data = row.get_value(0)?.as_blob().cloned().unwrap_or_default();
            chunks.push(data);
        }
        if chunks.is_empty() {
            return Ok(None);
        }
        let total_len: usize = chunks.iter().map(|c| c.len()).sum();
        let mut result = Vec::with_capacity(total_len);
        for chunk in chunks {
            result.extend_from_slice(&chunk);
        }
        Ok(Some(result))
    }

    pub async fn clear_pane_data(&self, pane_id: i32, kind: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "DELETE FROM pane_data WHERE pane_id = ?1 AND kind = ?2",
            (pane_id, kind),
        )
        .await?;
        Ok(())
    }

    pub async fn get_pane_cwd(&self, pane_id: i32) -> Result<Option<String>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query("SELECT cwd FROM panes WHERE id = ?1", [pane_id])
            .await?;
        match rows.next().await? {
            Some(row) => Ok(row.get_value(0)?.as_text().cloned()),
            None => Ok(None),
        }
    }

    pub async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("UPDATE panes SET cwd = ?1 WHERE id = ?2", (cwd, pane_id))
            .await?;
        Ok(())
    }

    pub async fn set_pane_status(&self, pane_id: i32, status: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "UPDATE panes SET status = ?1 WHERE id = ?2",
            (status, pane_id),
        )
        .await?;
        Ok(())
    }

    pub async fn set_pane_extra_field(&self, pane_id: i32, key: &str, value: &str) -> Result<()> {
        let conn = self.db.connect()?;
        let extra_str = {
            let mut rows = conn
                .query("SELECT extra FROM panes WHERE id = ?1", [pane_id])
                .await?;
            match rows.next().await? {
                Some(row) => row
                    .get_value(0)?
                    .as_text()
                    .cloned()
                    .unwrap_or_else(|| "{}".to_string()),
                None => "{}".to_string(),
            }
        };
        let mut extra: serde_json::Value =
            serde_json::from_str(&extra_str).unwrap_or(serde_json::json!({}));
        if let Some(obj) = extra.as_object_mut() {
            obj.insert(
                key.to_string(),
                serde_json::Value::String(value.to_string()),
            );
        }
        let new_extra = serde_json::to_string(&extra)?;
        conn.execute(
            "UPDATE panes SET extra = ?1 WHERE id = ?2",
            (new_extra.as_str(), pane_id),
        )
        .await?;
        Ok(())
    }

    // ── Session ──────────────────────────────────────────────────────────

    pub async fn save_session(
        &self,
        data: &str,
        focused_ws: i32,
        focused_pane_id: Option<i32>,
        focused_tab_id: Option<i32>,
    ) -> Result<()> {
        let json_data: serde_json::Value =
            serde_json::from_str(data).unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
        let data_str = serde_json::to_string(&json_data)?;
        let conn = self.db.connect()?;
        let exists = {
            let mut rows = conn
                .query("SELECT 1 FROM sessions WHERE id = 1", ())
                .await?;
            rows.next().await?.is_some()
        };
        if exists {
            conn.execute(
                "UPDATE sessions SET data = ?1, focused_ws = ?2, focused_pane_id = ?3, focused_tab_id = ?4 WHERE id = 1",
                (data_str.as_str(), focused_ws, focused_pane_id, focused_tab_id),
            )
            .await?;
        } else {
            conn.execute("INSERT INTO sessions (id, data, focused_ws, focused_pane_id, focused_tab_id) VALUES (1, ?1, ?2, ?3, ?4)", (data_str.as_str(), focused_ws, focused_pane_id, focused_tab_id)).await?;
        }
        Ok(())
    }

    pub async fn load_session(&self) -> Result<Option<(String, i32, Option<i32>, Option<i32>)>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query(
                "SELECT data, focused_ws, focused_pane_id, focused_tab_id FROM sessions WHERE id = 1",
                (),
            )
            .await?;
        match rows.next().await? {
            Some(row) => {
                let data = row
                    .get_value(0)?
                    .as_text()
                    .cloned()
                    .unwrap_or_else(|| "{}".to_string());
                let focused_ws = row.get_value(1)?.as_integer().copied().unwrap_or(0) as i32;
                let focused_pane_id = row.get_value(2)?.as_integer().map(|v| *v as i32);
                let focused_tab_id = row.get_value(3)?.as_integer().map(|v| *v as i32);
                Ok(Some((data, focused_ws, focused_pane_id, focused_tab_id)))
            }
            None => Ok(None),
        }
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
        let conn = self.db.connect()?;
        conn.execute("INSERT INTO notifications (title, body, level, source, scope_type, scope_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", (title, body, level, source, scope_type, scope_id)).await?;
        let id = conn.last_insert_rowid() as i32;
        let mut rows = conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE id = ?1", [id]).await?;
        let row = rows
            .next()
            .await?
            .context("failed to fetch inserted notification")?;
        let notification = notification_from_row(row)?;
        let _ = self.notification_tx.send(notification.clone());
        Ok(notification)
    }

    pub async fn list_notifications(
        &self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        unread_only: Option<bool>,
    ) -> Result<Vec<Notification>> {
        let conn = self.db.connect()?;
        let mut rows = match (scope_type, scope_id, unread_only) {
            (Some(st), Some(si), Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND scope_id = ?2 AND read = FALSE ORDER BY created_at DESC", (st, si)).await?
            }
            (Some(st), Some(si), _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND scope_id = ?2 ORDER BY created_at DESC", (st, si)).await?
            }
            (Some(st), None, Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 AND read = FALSE ORDER BY created_at DESC", [st]).await?
            }
            (Some(st), None, _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_type = ?1 ORDER BY created_at DESC", [st]).await?
            }
            (None, Some(si), Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_id = ?1 AND read = FALSE ORDER BY created_at DESC", [si]).await?
            }
            (None, Some(si), _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE scope_id = ?1 ORDER BY created_at DESC", [si]).await?
            }
            (None, None, Some(true)) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE read = FALSE ORDER BY created_at DESC", ()).await?
            }
            (None, None, _) => {
                conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications ORDER BY created_at DESC", ()).await?
            }
        };
        let mut notifications = Vec::new();
        while let Some(row) = rows.next().await? {
            notifications.push(notification_from_row(row)?);
        }
        Ok(notifications)
    }

    pub async fn get_notification(&self, id: i32) -> Result<Option<Notification>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, title, body, level, source, scope_type, scope_id, read, created_at FROM notifications WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(notification_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn mark_notification_read(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("UPDATE notifications SET read = TRUE WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM notifications WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    // ── Users ──────────────────────────────────────────────────────────────

    pub async fn add_user(&self, username: &str) -> Result<crate::users::User> {
        let uuid = uuid::Uuid::new_v4().to_string();
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO users (uuid, username) VALUES (?1, ?2)",
            (uuid.as_str(), username),
        )
        .await
        .context("failed to insert user")?;
        Ok(crate::users::User {
            uuid,
            username: username.to_string(),
        })
    }

    pub async fn remove_user(&self, uuid: &str) -> Result<crate::users::User> {
        let conn = self.db.connect()?;
        let user = self
            .get_user(uuid)
            .await?
            .ok_or_else(|| anyhow::anyhow!("user not found: {}", uuid))?;
        conn.execute("DELETE FROM users WHERE uuid = ?1", [uuid])
            .await?;
        Ok(user)
    }

    pub async fn remove_user_by_username(&self, username: &str) -> Result<crate::users::User> {
        let conn = self.db.connect()?;
        let user = {
            let mut rows = conn
                .query(
                    "SELECT uuid, username FROM users WHERE username = ?1",
                    [username],
                )
                .await?;
            match rows.next().await? {
                Some(row) => crate::users::User {
                    uuid: row.get_value(0)?.as_text().cloned().unwrap_or_default(),
                    username: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
                },
                None => anyhow::bail!("user not found: {}", username),
            }
        };
        conn.execute("DELETE FROM users WHERE username = ?1", [username])
            .await?;
        Ok(user)
    }

    pub async fn get_user(&self, uuid: &str) -> Result<Option<crate::users::User>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query("SELECT uuid, username FROM users WHERE uuid = ?1", [uuid])
            .await?;
        match rows.next().await? {
            Some(row) => Ok(Some(crate::users::User {
                uuid: row.get_value(0)?.as_text().cloned().unwrap_or_default(),
                username: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
            })),
            None => Ok(None),
        }
    }

    pub async fn list_users(&self) -> Result<Vec<crate::users::User>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query("SELECT uuid, username FROM users ORDER BY username", ())
            .await?;
        let mut users = Vec::new();
        while let Some(row) = rows.next().await? {
            users.push(crate::users::User {
                uuid: row.get_value(0)?.as_text().cloned().unwrap_or_default(),
                username: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
            });
        }
        Ok(users)
    }
}

// ── PaneDb trait implementation ─────────────────────────────────────────

#[async_trait::async_trait]
impl PaneDb for Database {
    async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> Result<()> {
        Database::set_pane_cwd(self, pane_id, cwd).await
    }

    async fn set_pane_status(&self, pane_id: i32, status: &str) -> Result<()> {
        Database::set_pane_status(self, pane_id, status).await
    }

    async fn set_pane_extra_field(&self, pane_id: i32, key: &str, value: &str) -> Result<()> {
        Database::set_pane_extra_field(self, pane_id, key, value).await
    }

    async fn append_pane_data(&self, pane_id: i32, kind: &str, data: &[u8]) -> Result<()> {
        Database::append_pane_data(self, pane_id, kind, data).await
    }

    async fn load_pane_data(&self, pane_id: i32, kind: &str) -> Result<Option<Vec<u8>>> {
        Database::load_pane_data(self, pane_id, kind).await
    }

    async fn clear_pane_data(&self, pane_id: i32, kind: &str) -> Result<()> {
        Database::clear_pane_data(self, pane_id, kind).await
    }

    async fn get_pane_cwd(&self, pane_id: i32) -> Result<Option<String>> {
        Database::get_pane_cwd(self, pane_id).await
    }
}

// ── DbArc: wraps Arc<Mutex<Database>> as Arc<dyn PaneDb> ─────────────────

pub type DbArc = Arc<dyn PaneDb>;

pub fn new_db_arc(db: Arc<tokio::sync::Mutex<Database>>) -> DbArc {
    Arc::new(DbArcInner(db))
}

struct DbArcInner(Arc<tokio::sync::Mutex<Database>>);

#[async_trait::async_trait]
impl PaneDb for DbArcInner {
    async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> anyhow::Result<()> {
        let db = self.0.lock().await;
        db.set_pane_cwd(pane_id, cwd).await
    }

    async fn set_pane_status(&self, pane_id: i32, status: &str) -> anyhow::Result<()> {
        let db = self.0.lock().await;
        db.set_pane_status(pane_id, status).await
    }

    async fn set_pane_extra_field(
        &self,
        pane_id: i32,
        key: &str,
        value: &str,
    ) -> anyhow::Result<()> {
        let db = self.0.lock().await;
        db.set_pane_extra_field(pane_id, key, value).await
    }

    async fn append_pane_data(&self, pane_id: i32, kind: &str, data: &[u8]) -> anyhow::Result<()> {
        let db = self.0.lock().await;
        db.append_pane_data(pane_id, kind, data).await
    }

    async fn load_pane_data(&self, pane_id: i32, kind: &str) -> anyhow::Result<Option<Vec<u8>>> {
        let db = self.0.lock().await;
        db.load_pane_data(pane_id, kind).await
    }

    async fn clear_pane_data(&self, pane_id: i32, kind: &str) -> anyhow::Result<()> {
        let db = self.0.lock().await;
        db.clear_pane_data(pane_id, kind).await
    }

    async fn get_pane_cwd(&self, pane_id: i32) -> anyhow::Result<Option<String>> {
        let db = self.0.lock().await;
        db.get_pane_cwd(pane_id).await
    }
}

// ── Domain Types ──────────────────────────────────────────────────────────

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

fn workspace_from_row(row: turso::Row) -> Result<Workspace> {
    Ok(Workspace {
        id: row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32,
        name: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
        cwd: row.get_value(2)?.as_text().cloned(),
        icon: row.get_value(3)?.as_text().cloned(),
        position: row.get_value(4)?.as_integer().copied().unwrap_or(0) as u32,
        created_at: row.get_value(5)?.as_text().cloned().unwrap_or_default(),
        updated_at: row.get_value(6)?.as_text().cloned().unwrap_or_default(),
    })
}

fn environment_from_row(row: turso::Row) -> Result<Environment> {
    Ok(Environment {
        id: row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32,
        workspace_id: row.get_value(1)?.as_integer().copied().unwrap_or(0) as i32,
        name: row.get_value(2)?.as_text().cloned().unwrap_or_default(),
        created_at: row.get_value(3)?.as_text().cloned().unwrap_or_default(),
        updated_at: row.get_value(4)?.as_text().cloned().unwrap_or_default(),
    })
}

fn env_from_row(row: turso::Row) -> Result<Env> {
    Ok(Env {
        key: row.get_value(0)?.as_text().cloned().unwrap_or_default(),
        value: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
        environment: row.get_value(2)?.as_text().cloned().unwrap_or_default(),
        created_at: row.get_value(3)?.as_text().cloned().unwrap_or_default(),
        updated_at: row.get_value(4)?.as_text().cloned().unwrap_or_default(),
    })
}

fn task_from_row(row: turso::Row) -> Result<Task> {
    let depends_str = row.get_value(3)?.as_text().cloned().unwrap_or_else(|| "[]".to_string());
    let depends: Vec<String> = serde_json::from_str(&depends_str).unwrap_or_default();
    Ok(Task {
        name: row.get_value(0)?.as_text().cloned().unwrap_or_default(),
        command: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
        description: row.get_value(2)?.as_text().cloned().unwrap_or_default(),
        depends,
    })
}

fn tab_from_row(row: turso::Row) -> Result<Tab> {
    Ok(Tab {
        id: row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32,
        workspace_id: row.get_value(1)?.as_integer().copied().unwrap_or(0) as i32,
        name: row.get_value(2)?.as_text().cloned().unwrap_or_default(),
        icon: row.get_value(3)?.as_text().cloned(),
        position: row.get_value(4)?.as_integer().copied().unwrap_or(0) as u32,
        created_at: row.get_value(5)?.as_text().cloned().unwrap_or_default(),
        updated_at: row.get_value(6)?.as_text().cloned().unwrap_or_default(),
    })
}

fn pane_from_row(row: turso::Row) -> Result<Pane> {
    let status_str = row.get_value(7)?.as_text().cloned().unwrap_or_default();
    let status = match status_str.as_str() {
        "running" => PaneStatus::Running,
        "error" => PaneStatus::Error,
        "exited" => PaneStatus::Exited,
        _ => PaneStatus::Idle,
    };
    let extra_str = row
        .get_value(13)?
        .as_text()
        .cloned()
        .unwrap_or_else(|| "{}".to_string());
    let extra: serde_json::Value =
        serde_json::from_str(&extra_str).unwrap_or(serde_json::json!({}));
    Ok(Pane {
        id: row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32,
        tab_id: row.get_value(1)?.as_integer().copied().unwrap_or(0) as i32,
        kind: row.get_value(2)?.as_text().cloned().unwrap_or_default(),
        name: row.get_value(3)?.as_text().cloned().unwrap_or_default(),
        icon: row.get_value(4)?.as_text().cloned(),
        description: row.get_value(5)?.as_text().cloned(),
        cwd: row.get_value(6)?.as_text().cloned(),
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
        position: row.get_value(10)?.as_integer().copied().unwrap_or(0) as u32,
        column_idx: row.get_value(11)?.as_integer().copied().unwrap_or(0) as u32,
        row_idx: row.get_value(12)?.as_integer().copied().unwrap_or(0) as u32,
        extra,
        created_at: row.get_value(14)?.as_text().cloned().unwrap_or_default(),
        updated_at: row.get_value(15)?.as_text().cloned().unwrap_or_default(),
    })
}

fn notification_from_row(row: turso::Row) -> Result<Notification> {
    Ok(Notification {
        id: row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32,
        title: row.get_value(1)?.as_text().cloned().unwrap_or_default(),
        body: row.get_value(2)?.as_text().cloned().unwrap_or_default(),
        level: row.get_value(3)?.as_text().cloned().unwrap_or_default(),
        source: row.get_value(4)?.as_text().cloned().unwrap_or_default(),
        scope_type: row.get_value(5)?.as_text().cloned().unwrap_or_default(),
        scope_id: row.get_value(6)?.as_integer().map(|v| *v as i32),
        read: row
            .get_value(7)?
            .as_integer()
            .map(|v| *v != 0)
            .unwrap_or(false),
        created_at: row.get_value(8)?.as_text().cloned().unwrap_or_default(),
    })
}
