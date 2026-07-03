pub fn row_text(row: &turso::Row, idx: usize) -> anyhow::Result<String> {
    row.get_value(idx)?
        .as_text()
        .cloned()
        .ok_or_else(|| anyhow::anyhow!("expected text at column {}", idx))
}

pub fn row_optional_text(row: &turso::Row, idx: usize) -> anyhow::Result<Option<String>> {
    Ok(row.get_value(idx)?.as_text().cloned())
}

pub fn row_int(row: &turso::Row, idx: usize) -> anyhow::Result<i32> {
    row.get_value(idx)?
        .as_integer()
        .copied()
        .map(|v| v as i32)
        .ok_or_else(|| anyhow::anyhow!("expected integer at column {}", idx))
}

pub fn row_optional_int(row: &turso::Row, idx: usize) -> anyhow::Result<Option<i32>> {
    Ok(row.get_value(idx)?.as_integer().copied().map(|v| v as i32))
}

pub fn row_uint(row: &turso::Row, idx: usize) -> anyhow::Result<u32> {
    row.get_value(idx)?
        .as_integer()
        .copied()
        .map(|v| v as u32)
        .ok_or_else(|| anyhow::anyhow!("expected unsigned integer at column {}", idx))
}
