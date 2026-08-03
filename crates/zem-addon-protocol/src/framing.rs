//! Line-delimited JSON framing shared by every side of the addon protocol.

use anyhow::Result;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt};

use crate::JsonMessage;

/// Serialize a message as a newline-terminated JSON line and write it out.
pub async fn write_message<W>(writer: &mut W, msg: &JsonMessage) -> Result<()>
where
    W: AsyncWriteExt + Unpin,
{
    let mut line = serde_json::to_string(msg)?;
    line.push('\n');
    writer.write_all(line.as_bytes()).await?;
    writer.flush().await?;
    Ok(())
}

/// Read a single message, returning `Ok(None)` when the stream closes.
pub async fn read_message<R>(reader: &mut R) -> Result<Option<JsonMessage>>
where
    R: AsyncBufReadExt + Unpin,
{
    let mut line = String::new();
    match reader.read_line(&mut line).await {
        Ok(0) => Ok(None),
        Ok(_) => Ok(Some(serde_json::from_str(&line)?)),
        Err(e) => Err(e.into()),
    }
}
