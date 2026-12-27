use anyhow::Result;
use sqlx::Row;

use crate::types::Column;
use crate::util::row::{row_int, row_text, row_uint};

/// Read a legacy `columns` row while converting old databases onto tab documents.
pub(crate) fn column_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Column> {
    let mut column = Column::new(row_int(row, 1)?, row_uint(row, 2)?, row.try_get::<f64, _>(3)?);
    column.id = row_int(row, 0)?;
    column.created_at = row_text(row, 4)?;
    column.updated_at = row_text(row, 5)?;
    Ok(column)
}
