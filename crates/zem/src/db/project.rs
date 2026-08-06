use crate::Project;
use anyhow::Result;
use sqlx::Row;

use super::{project_from_row, Database};

impl Database {
    pub async fn upsert_project(&self, project: &Project) -> Result<Project> {
        if project.id == 0 {
            let mut tx = self.pool.begin().await?;
            let row = sqlx::query(
                "INSERT INTO projects (name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) RETURNING id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at",
            )
            .bind(project.name.as_str())
            .bind(project.workspace_id)
            .bind(project.cwd.as_deref())
            .bind(project.base_directory.as_deref())
            .bind(project.icon.as_deref())
            .bind(project.position as i32)
            .bind(project.pinned)
            .bind(project.active_environment_id)
            .fetch_one(&mut *tx)
            .await?;
            let id: i32 = row.get(0);
            sqlx::query("INSERT INTO environments (project_id, name) VALUES (?1, 'development')")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO tabs (project_id, name, position) VALUES (?1, 'Terminal', 0)")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            Ok(project_from_row(&row)?)
        } else {
            let row = sqlx::query(
                "UPDATE projects SET name = ?1, workspace_id = ?2, cwd = ?3, base_directory = ?4, icon = ?5, position = ?6, pinned = ?7, active_environment_id = ?8 WHERE id = ?9 RETURNING id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at",
            )
            .bind(project.name.as_str())
            .bind(project.workspace_id)
            .bind(project.cwd.as_deref())
            .bind(project.base_directory.as_deref())
            .bind(project.icon.as_deref())
            .bind(project.position as i32)
            .bind(project.pinned)
            .bind(project.active_environment_id)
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
        let row = sqlx::query("SELECT id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at FROM projects WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(project_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_projects(&self) -> Result<Vec<Project>> {
        let rows = sqlx::query("SELECT id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at FROM projects ORDER BY position")
            .fetch_all(&self.pool)
            .await?;
        let mut projects = Vec::new();
        for row in rows {
            projects.push(project_from_row(&row)?);
        }
        Ok(projects)
    }

    pub async fn list_projects_by_workspace(&self, workspace_id: i32) -> Result<Vec<Project>> {
        let rows = sqlx::query("SELECT id, name, workspace_id, cwd, base_directory, icon, position, pinned, active_environment_id, created_at, updated_at FROM projects WHERE workspace_id = ?1 ORDER BY position")
            .bind(workspace_id)
            .fetch_all(&self.pool)
            .await?;
        let mut projects = Vec::new();
        for row in rows {
            projects.push(project_from_row(&row)?);
        }
        Ok(projects)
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
