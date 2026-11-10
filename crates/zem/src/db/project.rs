use crate::Project;
use anyhow::Result;
use sqlx::Row;

use super::{project_from_row, Database};

impl Database {
    /// Insert or update a project. Callers updating an existing project must
    /// carry `temp_cwd` through (clone the project from the DB first); the
    /// dedicated [`Database::set_project_temp_cwd`] is the only place that
    /// should write the dynamic working directory.
    pub async fn upsert_project(&self, project: &Project) -> Result<Project> {
        if project.id == 0 {
            let mut tx = self.pool.begin().await?;
            let row = sqlx::query(
                "INSERT INTO projects (name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, temp_cwd, color) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) RETURNING id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id",
            )
            .bind(project.name.as_str())
            .bind(project.workspace_id)
            .bind(project.cwd.as_deref())
            .bind(project.base_directory.as_deref())
            .bind(project.icon.as_deref())
            .bind(project.position as i32)
            .bind(project.pinned)
            .bind(project.active_environment_id)
            .bind(project.temp_cwd.as_deref())
            .bind(project.color.as_deref())
            .fetch_one(&mut *tx)
            .await?;
            let id: i32 = row.get(0);
            sqlx::query("INSERT INTO environments (project_id, name) VALUES (?1, 'development')")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO tabs (project_id, name, position) VALUES (?1, 'Tab #1', 0)")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            // The project's first tab is its focused tab.
            sqlx::query("UPDATE projects SET focused_tab_id = (SELECT id FROM tabs WHERE project_id = ?1 ORDER BY position LIMIT 1) WHERE id = ?1")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            Ok(self.get_project(id).await?.unwrap_or_else(|| project.clone()))
        } else {
            let row = sqlx::query(
                "UPDATE projects SET name = ?1, workspace_id = ?2, cwd = ?3, base_directory = ?4, icon = ?5, position = ?6, pinned = ?7, active_environment_id = ?8, temp_cwd = ?9, color = ?10 WHERE id = ?11 RETURNING id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id",
            )
            .bind(project.name.as_str())
            .bind(project.workspace_id)
            .bind(project.cwd.as_deref())
            .bind(project.base_directory.as_deref())
            .bind(project.icon.as_deref())
            .bind(project.position as i32)
            .bind(project.pinned)
            .bind(project.active_environment_id)
            .bind(project.temp_cwd.as_deref())
            .bind(project.color.as_deref())
            .bind(project.id)
            .fetch_optional(&self.pool)
            .await?;
            match row {
                Some(row) => Ok(project_from_row(&row)?),
                None => Ok(project.clone()),
            }
        }
    }

    pub async fn get_project(&self, id: i32) -> Result<Option<Project>> {
        let row = sqlx::query("SELECT id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id FROM projects WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(project_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_projects(&self) -> Result<Vec<Project>> {
        let rows = sqlx::query("SELECT id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id FROM projects ORDER BY position")
            .fetch_all(&self.pool)
            .await?;
        let mut projects = Vec::new();
        for row in rows {
            projects.push(project_from_row(&row)?);
        }
        Ok(projects)
    }

    pub async fn list_projects_by_workspace(&self, workspace_id: i32) -> Result<Vec<Project>> {
        let rows = sqlx::query("SELECT id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at, temp_cwd, color, focused_tab_id FROM projects WHERE workspace_id = ?1 ORDER BY position")
            .bind(workspace_id)
            .fetch_all(&self.pool)
            .await?;
        let mut projects = Vec::new();
        for row in rows {
            projects.push(project_from_row(&row)?);
        }
        Ok(projects)
    }

    /// Record the tab a project has focused. Focus is stored on the project so
    /// switching projects restores the tab the user left it on.
    pub async fn set_focused_tab(&self, project_id: i32, tab_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE projects SET focused_tab_id = ?1 WHERE id = ?2")
            .bind(tab_id)
            .bind(project_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Record the dynamically-set working directory for a project (e.g. the
    /// cwd a terminal pane navigated to). Resolution prefers the manual `cwd`
    /// when present and falls back to this `temp_cwd` otherwise.
    pub async fn set_project_temp_cwd(&self, project_id: i32, cwd: &str) -> Result<()> {
        sqlx::query("UPDATE projects SET temp_cwd = ?1 WHERE id = ?2")
            .bind(cwd)
            .bind(project_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn delete_project(&self, id: i32) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id IN (SELECT id FROM tabs WHERE project_id = ?1))",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM projects WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
