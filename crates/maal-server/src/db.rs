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
