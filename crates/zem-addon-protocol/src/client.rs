//! A single request/response client for the addon JSON protocol.
//!
//! Used by the zem host to talk to addon processes and by addons to talk to
//! the host's addon DB service. Requests are serialized over one persistent
//! connection that is transparently reconnected on failure.

use std::sync::Arc;

use anyhow::Result;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;
use tokio::sync::{mpsc, Mutex};

use crate::framing::{read_message, read_output_event, write_message};
use crate::{JsonMessage, OutputEvent};

/// How many unmatched lines a request will skip before the connection is
/// treated as desynchronized. Events and leftover replies from a cancelled
/// caller are skipped; a flood of them means the stream is no longer usable.
const MAX_UNMATCHED_MESSAGES: usize = 64;

struct Inner {
    socket_path: String,
    reader: Option<AsyncBufReader<tokio::net::unix::OwnedReadHalf>>,
    writer: Option<tokio::net::unix::OwnedWriteHalf>,
    next_id: u64,
}

/// Drop the socket if a request future is cancelled after the connection is
/// live. The next caller then reconnects instead of reading a leftover reply
/// that belonged to the cancelled request.
struct ResetConnectionOnDrop<'a> {
    inner: &'a mut Inner,
    armed: bool,
}

impl Drop for ResetConnectionOnDrop<'_> {
    fn drop(&mut self) {
        if self.armed {
            drop_connection(self.inner);
        }
    }
}

fn drop_connection(inner: &mut Inner) {
    inner.reader = None;
    inner.writer = None;
}

#[derive(Clone)]
pub struct JsonClient {
    inner: Arc<Mutex<Inner>>,
}

impl JsonClient {
    pub fn new(socket_path: String) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                socket_path,
                reader: None,
                writer: None,
                next_id: 1,
            })),
        }
    }

    async fn connect(inner: &mut Inner) -> Result<()> {
        let (read_half, write_half) = UnixStream::connect(&inner.socket_path).await?.into_split();
        inner.reader = Some(AsyncBufReader::new(read_half));
        inner.writer = Some(write_half);
        Ok(())
    }

    async fn write_line(inner: &mut Inner, line: &str) -> Result<()> {
        let writer = inner.writer.as_mut().expect("connected");
        writer.write_all(line.as_bytes()).await?;
        writer.flush().await?;
        Ok(())
    }

    /// Send a request and await the response that carries the same id.
    pub async fn request(
        &self,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value> {
        let mut inner = self.inner.lock().await;

        if inner.reader.is_none() {
            Self::connect(&mut inner).await?;
        }

        let id = inner.next_id;
        inner.next_id += 1;
        let msg = JsonMessage::request(id, method, params);
        let mut line = serde_json::to_string(&msg)?;
        line.push('\n');

        // Arm after the first connect so a cancelled in-flight request cannot
        // leave an unread reply on the socket for the next caller.
        let mut reset = ResetConnectionOnDrop {
            inner: &mut inner,
            armed: true,
        };

        // Send, reconnecting once if the connection is dead.
        if Self::write_line(reset.inner, &line).await.is_err() {
            drop_connection(reset.inner);
            Self::connect(reset.inner).await?;
            Self::write_line(reset.inner, &line).await?;
        }

        let resp = Self::read_matching(reset.inner, id, &line).await?;
        reset.armed = false;

        if let Some(err) = resp.error {
            return Err(anyhow::Error::new(err));
        }
        Ok(resp.result.unwrap_or(serde_json::Value::Null))
    }

    /// Read until the reply for `id` arrives. Skip events and leftover
    /// responses so a cancelled or late message cannot shift every later
    /// caller onto the wrong payload. On a dropped connection, reconnect and
    /// resend so the request is never silently lost.
    async fn read_matching(inner: &mut Inner, id: u64, line: &str) -> Result<JsonMessage> {
        let mut unmatched = 0usize;
        loop {
            let mut response_line = String::new();
            let read = {
                let reader = inner.reader.as_mut().expect("connected");
                reader.read_line(&mut response_line).await
            };
            match read {
                Ok(0) => {
                    drop_connection(inner);
                    Self::connect(inner).await?;
                    Self::write_line(inner, line).await?;
                }
                Ok(_) => {
                    let resp = serde_json::from_str::<JsonMessage>(&response_line)?;
                    if resp.id == Some(id) {
                        return Ok(resp);
                    }
                    unmatched += 1;
                    if unmatched > MAX_UNMATCHED_MESSAGES {
                        drop_connection(inner);
                        anyhow::bail!(
                            "addon response id mismatch: expected {id}, skipped {unmatched} unmatched messages"
                        );
                    }
                }
                Err(e) => return Err(e.into()),
            }
        }
    }

    /// Open a dedicated streaming connection and forward `output_event`
    /// messages for a pane into the returned channel.
    pub async fn subscribe_output(&self, pane_id: i32) -> Result<mpsc::Receiver<OutputEvent>> {
        let socket_path = self.inner.lock().await.socket_path.clone();
        let stream = UnixStream::connect(&socket_path).await?;
        let (reader, mut writer) = stream.into_split();

        let msg = JsonMessage::request(
            1,
            "subscribe_output",
            serde_json::json!({ "pane_id": pane_id }),
        );
        write_message(&mut writer, &msg).await?;

        let mut buf_reader = AsyncBufReader::new(reader);
        let ack = match read_message(&mut buf_reader).await? {
            Some(m) => m,
            None => {
                return Err(anyhow::anyhow!(
                    "connection closed before subscribe_output ack"
                ))
            }
        };
        if let Some(err) = ack.error {
            return Err(anyhow::Error::new(err));
        }

        let (tx, rx) = mpsc::channel(256);
        tokio::spawn(async move {
            while let Some(event) = read_output_event(&mut buf_reader).await.ok().flatten() {
                if tx.send(event).await.is_err() {
                    break;
                }
            }
        });
        Ok(rx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::AddonError;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::UnixListener;

    static SOCKET_SEQ: AtomicU64 = AtomicU64::new(1);

    fn socket_path() -> PathBuf {
        let n = SOCKET_SEQ.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "zem-jsonclient-{}-{n}.sock",
            std::process::id()
        ))
    }

    async fn bind_listener() -> (PathBuf, UnixListener) {
        let path = socket_path();
        let _ = std::fs::remove_file(&path);
        let listener = UnixListener::bind(&path).expect("bind mock addon socket");
        (path, listener)
    }

    async fn serve_echo(listener: UnixListener) {
        loop {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let (reader, mut writer) = stream.into_split();
                let mut reader = BufReader::new(reader);
                loop {
                    let mut line = String::new();
                    match reader.read_line(&mut line).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => {}
                    }
                    let req: JsonMessage = serde_json::from_str(&line).unwrap();
                    let method = req.method.clone().unwrap_or_default();
                    if method == "slow" {
                        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                    }
                    // Push an unrelated event before the real reply so the
                    // client has to skip a message that carries no id.
                    let event = JsonMessage::event("output_event", serde_json::json!({ "n": 1 }));
                    let mut event_line = serde_json::to_string(&event).unwrap();
                    event_line.push('\n');
                    if writer.write_all(event_line.as_bytes()).await.is_err() {
                        break;
                    }
                    let resp = JsonMessage::response(
                        req.id,
                        serde_json::json!({ "method": method, "params": req.params }),
                    );
                    let mut resp_line = serde_json::to_string(&resp).unwrap();
                    resp_line.push('\n');
                    if writer.write_all(resp_line.as_bytes()).await.is_err() {
                        break;
                    }
                }
            });
        }
    }

    #[tokio::test]
    async fn request_skips_events_and_returns_matching_payload() {
        let (path, listener) = bind_listener().await;
        tokio::spawn(serve_echo(listener));
        let client = JsonClient::new(path.to_string_lossy().into_owned());

        let first = client
            .request("alpha", serde_json::json!({ "n": 1 }))
            .await
            .unwrap();
        let second = client
            .request("beta", serde_json::json!({ "n": 2 }))
            .await
            .unwrap();

        assert_eq!(first["method"], "alpha");
        assert_eq!(second["method"], "beta");
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn cancelled_request_does_not_shift_the_next_reply() {
        let (path, listener) = bind_listener().await;
        tokio::spawn(serve_echo(listener));
        let client = JsonClient::new(path.to_string_lossy().into_owned());

        let slow = {
            let client = client.clone();
            tokio::spawn(async move { client.request("slow", serde_json::json!({})).await })
        };
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        slow.abort();
        let _ = slow.await;

        let result = client
            .request("after-cancel", serde_json::json!({ "ok": true }))
            .await
            .unwrap();
        assert_eq!(result["method"], "after-cancel");
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn leftover_reply_is_skipped_until_ids_match() {
        let (path, listener) = bind_listener().await;
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);

            let mut first = String::new();
            reader.read_line(&mut first).await.unwrap();
            let req1: JsonMessage = serde_json::from_str(&first).unwrap();
            // Hold the first reply until the second request arrives, then
            // write the replies in order. The client cancelled the first
            // waiter, so it must skip id 1 and keep id 2.
            let mut second = String::new();
            reader.read_line(&mut second).await.unwrap();
            let req2: JsonMessage = serde_json::from_str(&second).unwrap();

            for req in [req1, req2] {
                let resp = JsonMessage::response(
                    req.id,
                    serde_json::json!({ "method": req.method }),
                );
                let mut line = serde_json::to_string(&resp).unwrap();
                line.push('\n');
                writer.write_all(line.as_bytes()).await.unwrap();
            }
        });

        // Drive the socket without JsonClient's cancel-reset so this test
        // covers the skip-until-match path on a live connection.
        let stream = UnixStream::connect(&path).await.unwrap();
        let (reader, mut writer) = stream.into_split();
        let mut reader = AsyncBufReader::new(reader);
        let req1 = JsonMessage::request(1, "first", serde_json::json!({}));
        let req2 = JsonMessage::request(2, "second", serde_json::json!({}));
        for req in [&req1, &req2] {
            let mut line = serde_json::to_string(req).unwrap();
            line.push('\n');
            writer.write_all(line.as_bytes()).await.unwrap();
        }
        writer.flush().await.unwrap();

        let mut inner = Inner {
            socket_path: path.to_string_lossy().into_owned(),
            reader: Some(reader),
            writer: Some(writer),
            next_id: 3,
        };
        let matched = JsonClient::read_matching(&mut inner, 2, "{}\n")
            .await
            .unwrap();
        assert_eq!(matched.id, Some(2));
        assert_eq!(matched.result.unwrap()["method"], "second");
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn addon_error_with_matching_id_is_returned() {
        let (path, listener) = bind_listener().await;
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let mut line = String::new();
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            let resp = JsonMessage::error(req.id, AddonError::unknown_operation("stats.nope"));
            let mut out = serde_json::to_string(&resp).unwrap();
            out.push('\n');
            writer.write_all(out.as_bytes()).await.unwrap();
        });

        let client = JsonClient::new(path.to_string_lossy().into_owned());
        let err = client
            .request("execute_pane_operation", serde_json::json!({}))
            .await
            .unwrap_err();
        assert!(err.to_string().contains("unknown pane operation"));
        let _ = std::fs::remove_file(&path);
    }
}
