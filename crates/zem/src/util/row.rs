use anyhow::Context;
use sqlx::Row;

pub fn row_text(row: &sqlx::sqlite::SqliteRow, idx: usize) -> anyhow::Result<String> {
    row.try_get::<String, _>(idx)
        .context("expected text at column")
}

pub fn row_optional_text(
    row: &sqlx::sqlite::SqliteRow,
    idx: usize,
) -> anyhow::Result<Option<String>> {
    row.try_get::<Option<String>, _>(idx)
        .context("failed to get column")
}

pub fn row_int(row: &sqlx::sqlite::SqliteRow, idx: usize) -> anyhow::Result<i32> {
    row.try_get::<i32, _>(idx)
        .context("expected integer at column")
}

pub fn row_optional_int(row: &sqlx::sqlite::SqliteRow, idx: usize) -> anyhow::Result<Option<i32>> {
    row.try_get::<Option<i32>, _>(idx)
        .context("failed to get column")
}

pub fn row_uint(row: &sqlx::sqlite::SqliteRow, idx: usize) -> anyhow::Result<u32> {
    row.try_get::<i32, _>(idx)
        .context("expected integer at column")
        .map(|v| v as u32)
}
