use anyhow::Result;
use sqlx::Row;

use super::Database;
use crate::types::Column;
use crate::util::row::{row_int, row_text, row_uint};

pub(crate) fn column_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Column> {
    Ok(Column {
        id: row_int(row, 0)?,
        tab_id: row_int(row, 1)?,
        position: row_uint(row, 2)?,
        width: row.try_get::<f64, _>(3)?,
        created_at: row_text(row, 4)?,
        updated_at: row_text(row, 5)?,
    })
}

impl Database {
    pub async fn list_columns(&self, tab_id: i32) -> Result<Vec<Column>> {
        let rows = sqlx::query(
            "SELECT id, tab_id, position, width, created_at, updated_at FROM columns WHERE tab_id = ?1 ORDER BY position",
        )
        .bind(tab_id)
        .fetch_all(&self.pool)
        .await?;
        let mut columns = Vec::new();
        for row in rows {
            columns.push(column_from_row(&row)?);
        }
        Ok(columns)
    }

    pub async fn get_column(&self, id: i32) -> Result<Option<Column>> {
        let row = sqlx::query(
            "SELECT id, tab_id, position, width, created_at, updated_at FROM columns WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(column_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn create_column(&self, tab_id: i32, position: u32, width: f64) -> Result<Column> {
        let row = sqlx::query(
            "INSERT INTO columns (tab_id, position, width) VALUES (?1, ?2, ?3) RETURNING id, tab_id, position, width, created_at, updated_at",
        )
        .bind(tab_id)
        .bind(position as i32)
        .bind(width)
        .fetch_one(&self.pool)
        .await?;
        column_from_row(&row)
    }

    pub async fn update_column(
        &self,
        id: i32,
        position: Option<u32>,
        width: Option<f64>,
    ) -> Result<Column> {
        let existing = self
            .get_column(id)
            .await?
            .ok_or_else(|| anyhow::anyhow!("column not found"))?;
        let new_position = position.unwrap_or(existing.position);
        let new_width = width.unwrap_or(existing.width);
        let row = sqlx::query(
            "UPDATE columns SET position = ?1, width = ?2 WHERE id = ?3 RETURNING id, tab_id, position, width, created_at, updated_at",
        )
        .bind(new_position as i32)
        .bind(new_width)
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(column_from_row(&row)?),
            None => Ok(existing),
        }
    }

    pub async fn delete_column(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM columns WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Return the column at the given position, creating it (with `width`) if
    /// it does not exist yet. Used by the legacy pane API and preset/clone
    /// paths so every tiling pane ends up in a real column.
    pub async fn ensure_column_for_position(
        &self,
        tab_id: i32,
        position: u32,
        width: f64,
    ) -> Result<Column> {
        let row = sqlx::query(
            "SELECT id, tab_id, position, width, created_at, updated_at FROM columns WHERE tab_id = ?1 AND position = ?2",
        )
        .bind(tab_id)
        .bind(position as i32)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(column_from_row(&row)?),
            None => self.create_column(tab_id, position, width).await,
        }
    }

    /// Delete every column in the tab that has no panes left.
    /// Returns the ids of the removed columns.
    pub async fn delete_empty_columns(&self, tab_id: i32) -> Result<Vec<i32>> {
        let rows = sqlx::query(
            "SELECT id FROM columns WHERE tab_id = ?1 AND NOT EXISTS (SELECT 1 FROM panes WHERE panes.column_id = columns.id)",
        )
        .bind(tab_id)
        .fetch_all(&self.pool)
        .await?;
        let mut ids = Vec::new();
        for row in rows {
            ids.push(row_int(&row, 0)?);
        }
        for id in &ids {
            self.delete_column(*id).await?;
        }
        Ok(ids)
    }
}
