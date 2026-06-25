use anyhow::Result;
use turso::Row;

pub fn row_text(row: &Row, idx: usize) -> Result<String> {
    Ok(row.get_value(idx)?.as_text().cloned().unwrap_or_default())
}

pub fn row_int(row: &Row, idx: usize) -> Result<i32> {
    Ok(row.get_value(idx)?.as_integer().copied().unwrap_or(0) as i32)
}

pub fn row_uint(row: &Row, idx: usize) -> Result<u32> {
    Ok(row.get_value(idx)?.as_integer().copied().unwrap_or(0) as u32)
}

pub fn row_optional_text(row: &Row, idx: usize) -> Result<Option<String>> {
    Ok(row.get_value(idx)?.as_text().cloned())
}

pub fn row_optional_int(row: &Row, idx: usize) -> Result<Option<i32>> {
    Ok(row.get_value(idx)?.as_integer().map(|v| *v as i32))
}

pub fn row_optional_bool(row: &Row, idx: usize) -> Result<bool> {
    Ok(row
        .get_value(idx)?
        .as_integer()
        .map(|v| *v != 0)
        .unwrap_or(false))
}
