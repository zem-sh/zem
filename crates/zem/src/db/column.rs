use anyhow::Result;
use sqlx::Row;

use crate::types::Column;
use crate::util::row::{row_int, row_text, row_uint};

/// Read a legacy `columns` row while converting old databases onto tab documents.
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
