//! A single request/response client for the addon JSON protocol.
//!
//! Used by the zem host to talk to addon processes and by addons to talk to
//! the host's addon DB service. Requests are serialized over one persistent
//! connection. Failed requests are never resent; later requests reconnect.

use std::sync::Arc;
use std::time::Duration;

use anyhow::Result;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader as AsyncBufReader};
use tokio::net::UnixStream;
use tokio::sync::{mpsc, Mutex};

use crate::framing::{
    encode_input_request, read_message, read_output_event, write_message,
};
use crate::{AddonError, InputRequestMeta, JsonMessage, OutputEvent};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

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

    async fn write_bytes(inner: &mut Inner, bytes: &[u8]) -> Result<()> {
        let writer = inner.writer.as_mut().expect("connected");
        writer.write_all(bytes).await?;
        writer.flush().await?;
        Ok(())
    }

    async fn write_line(inner: &mut Inner, line: &str) -> Result<()> {
        Self::write_bytes(inner, line.as_bytes()).await
    }

    /// Send a binary pane-input request (raw bytes with JSON metadata) and await
    /// its JSON ack. Keeps the same serialization/cancellation semantics as
    /// [`JsonClient::request`], but avoids base64 + JSON string encoding for
    /// every keystroke.
    pub async fn write_input(
        &self,
        meta: &InputRequestMeta,
        data: &[u8],
    ) -> Result<serde_json::Value> {
        self.write_input_with_timeout(meta, data, REQUEST_TIMEOUT)
            .await
    }

    async fn write_input_with_timeout(
        &self,
        meta: &InputRequestMeta,
        data: &[u8],
        timeout: Duration,
    ) -> Result<serde_json::Value> {
        tokio::time::timeout(timeout, async {
            let mut inner = self.inner.lock().await;
            let mut reset = ResetConnectionOnDrop {
                inner: &mut inner,
                armed: true,
            };
            if reset.inner.reader.is_none() {
                Self::connect(reset.inner).await?;
            }
            let id = reset.inner.next_id;
            reset.inner.next_id += 1;
            let frame = encode_input_request(id, meta, data)?;
            Self::write_bytes(reset.inner, &frame).await?;
            let resp = Self::read_matching(reset.inner, id).await?;
            reset.armed = false;
            if let Some(err) = resp.error {
                return Err(anyhow::Error::new(err));
            }
            Ok(resp.result.unwrap_or(serde_json::Value::Null))
        })
        .await
        .map_err(|_| anyhow::Error::new(AddonError::timeout("addon request deadline exceeded")))?
    }

    /// Send once and await the response that carries the same id.
    /// The 30-second deadline includes queueing, connection, and all I/O.
    /// A transport failure does not imply the request was not executed.
    pub async fn request(
        &self,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value> {
        self.request_with_timeout(method, params, REQUEST_TIMEOUT)
            .await
    }

    async fn request_with_timeout(
        &self,
        method: &str,
        params: serde_json::Value,
        timeout: Duration,
    ) -> Result<serde_json::Value> {
        tokio::time::timeout(timeout, async {
            let mut inner = self.inner.lock().await;
            // Only the lock owner can reset the socket. Cancelling a queued
            // request must not disturb the request currently using it.
            let mut reset = ResetConnectionOnDrop {
                inner: &mut inner,
                armed: true,
            };

            if reset.inner.reader.is_none() {
                Self::connect(reset.inner).await?;
            }

            let id = reset.inner.next_id;
            reset.inner.next_id += 1;
            let msg = JsonMessage::request(id, method, params);
            let mut line = serde_json::to_string(&msg)?;
            line.push('\n');

            // Even a failed write may have delivered the mutation. Never retry
            // a request whose execution outcome is unknown.
            Self::write_line(reset.inner, &line).await?;
            let resp = Self::read_matching(reset.inner, id).await?;
            reset.armed = false;

            if let Some(err) = resp.error {
                return Err(anyhow::Error::new(err));
            }
            Ok(resp.result.unwrap_or(serde_json::Value::Null))
        })
        .await
        .map_err(|_| anyhow::Error::new(AddonError::timeout("addon request deadline exceeded")))?
    }

    /// Read until the reply for `id` arrives. Skip events and leftover
    /// responses so a cancelled or late message cannot shift every later
    /// caller onto the wrong payload. A lost reply is an error, not permission
    /// to resend a potentially executed mutation.
    async fn read_matching(inner: &mut Inner, id: u64) -> Result<JsonMessage> {
        let mut unmatched = 0usize;
        loop {
            let mut response_line = String::new();
            let read = {
                let reader = inner.reader.as_mut().expect("connected");
                reader.read_line(&mut response_line).await
            };
            match read {
                Ok(0) => {
                    anyhow::bail!("addon connection closed before response for request {id}");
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
        std::env::temp_dir().join(format!("zem-jsonclient-{}-{n}.sock", std::process::id()))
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
        let (received_tx, received_rx) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let mut line = String::new();
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            received_tx.send(()).unwrap();
            line.clear();
            assert_eq!(reader.read_line(&mut line).await.unwrap(), 0);
            // A late reply on the cancelled connection cannot reach the next caller.
            let _ = write_message(
                &mut writer,
                &JsonMessage::response(req.id, serde_json::json!("cancelled")),
            )
            .await;
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            write_message(
                &mut writer,
                &JsonMessage::response(req.id, serde_json::json!({ "method": req.method })),
            )
            .await
            .unwrap();
        });
        let client = JsonClient::new(path.to_string_lossy().into_owned());

        let slow = {
            let client = client.clone();
            tokio::spawn(async move { client.request("slow", serde_json::json!({})).await })
        };
        received_rx.await.unwrap();
        slow.abort();
        let _ = slow.await;

        let result = client
            .request("after-cancel", serde_json::json!({ "ok": true }))
            .await
            .unwrap();
        assert_eq!(result["method"], "after-cancel");
        server.await.unwrap();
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
                let resp =
                    JsonMessage::response(req.id, serde_json::json!({ "method": req.method }));
                let mut line = serde_json::to_string(&resp).unwrap();
                line.push('\n');
                writer.write_all(line.as_bytes()).await.unwrap();
            }
        });

        // Drive the socket without JsonClient's cancel-reset so this test
        // covers the skip-until-match path on a live connection.
        let stream = UnixStream::connect(&path).await.unwrap();
        let (reader, mut writer) = stream.into_split();
        let reader = AsyncBufReader::new(reader);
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
        let matched = JsonClient::read_matching(&mut inner, 2).await.unwrap();
        assert_eq!(matched.id, Some(2));
        assert_eq!(matched.result.unwrap()["method"], "second");
        let _ = std::fs::remove_file(&path);
    }

    fn assert_timeout(err: anyhow::Error) {
        assert_eq!(
            err.downcast_ref::<AddonError>().unwrap().code,
            crate::ERR_TIMEOUT
        );
    }

    #[tokio::test]
    async fn lost_mutation_response_is_not_resent_and_next_request_recovers() {
        let (path, listener) = bind_listener().await;
        let executions = Arc::new(AtomicU64::new(0));
        let server_executions = executions.clone();
        let server = tokio::spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                let (reader, mut writer) = stream.into_split();
                let mut reader = BufReader::new(reader);
                let mut line = String::new();
                reader.read_line(&mut line).await.unwrap();
                let req: JsonMessage = serde_json::from_str(&line).unwrap();
                if req.method.as_deref() == Some("mutate") {
                    server_executions.fetch_add(1, Ordering::SeqCst);
                    // Execute, then lose the response by closing the socket.
                    continue;
                }
                write_message(
                    &mut writer,
                    &JsonMessage::response(req.id, serde_json::json!("fresh")),
                )
                .await
                .unwrap();
                break;
            }
        });
        let client = JsonClient::new(path.to_string_lossy().into_owned());
        let err = client
            .request_with_timeout("mutate", serde_json::json!({}), Duration::from_millis(200))
            .await
            .unwrap_err();
        assert!(err
            .to_string()
            .contains("connection closed before response"));
        assert_eq!(executions.load(Ordering::SeqCst), 1);
        let result = client
            .request("fresh", serde_json::json!({}))
            .await
            .unwrap();
        assert_eq!(result, "fresh");
        server.await.unwrap();
        assert_eq!(executions.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn failed_write_is_not_resent_and_next_request_recovers() {
        let (path, listener) = bind_listener().await;
        let client = JsonClient::new(path.to_string_lossy().into_owned());
        {
            let mut inner = client.inner.lock().await;
            JsonClient::connect(&mut inner).await.unwrap();
            inner.writer.as_mut().unwrap().shutdown().await.unwrap();
        }
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut line = String::new();
            assert_eq!(
                BufReader::new(&mut stream)
                    .read_line(&mut line)
                    .await
                    .unwrap(),
                0
            );
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            assert_eq!(req.method.as_deref(), Some("fresh"));
            write_message(
                &mut writer,
                &JsonMessage::response(req.id, serde_json::json!("fresh")),
            )
            .await
            .unwrap();
        });
        assert!(client
            .request("mutate", serde_json::json!({}))
            .await
            .is_err());
        assert_eq!(
            client
                .request("fresh", serde_json::json!({}))
                .await
                .unwrap(),
            "fresh"
        );
        server.await.unwrap();
    }

    #[tokio::test]
    async fn stalled_partial_response_times_out_and_next_request_recovers() {
        let (path, listener) = bind_listener().await;
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let mut line = String::new();
            reader.read_line(&mut line).await.unwrap();
            writer.write_all(b"{\"id\":1,\"result\":").await.unwrap();
            line.clear();
            // The deadline must close the interrupted connection.
            assert_eq!(reader.read_line(&mut line).await.unwrap(), 0);
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            write_message(
                &mut writer,
                &JsonMessage::response(req.id, serde_json::json!("fresh")),
            )
            .await
            .unwrap();
        });
        let client = JsonClient::new(path.to_string_lossy().into_owned());
        let started = tokio::time::Instant::now();
        let err = client
            .request_with_timeout("stall", serde_json::json!({}), Duration::from_millis(100))
            .await
            .unwrap_err();
        assert_timeout(err);
        assert!(started.elapsed() < Duration::from_secs(2));
        let inner = client.inner.lock().await;
        assert!(inner.reader.is_none() && inner.writer.is_none());
        drop(inner);
        assert_eq!(
            client
                .request("fresh", serde_json::json!({}))
                .await
                .unwrap(),
            "fresh"
        );
        server.await.unwrap();
    }

    #[tokio::test]
    async fn queued_request_times_out_without_cancelling_lock_owner() {
        let (path, listener) = bind_listener().await;
        let (received_tx, received_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let mut line = String::new();
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            received_tx.send(()).unwrap();
            release_rx.await.unwrap();
            write_message(
                &mut writer,
                &JsonMessage::response(req.id, serde_json::json!("owner")),
            )
            .await
            .unwrap();
            line.clear();
            reader.read_line(&mut line).await.unwrap();
            let req: JsonMessage = serde_json::from_str(&line).unwrap();
            assert_eq!(req.method.as_deref(), Some("fresh"));
            write_message(
                &mut writer,
                &JsonMessage::response(req.id, serde_json::json!("fresh")),
            )
            .await
            .unwrap();
        });
        let client = JsonClient::new(path.to_string_lossy().into_owned());
        let owner = {
            let client = client.clone();
            tokio::spawn(async move { client.request("owner", serde_json::json!({})).await })
        };
        received_rx.await.unwrap();
        let started = tokio::time::Instant::now();
        let err = client
            .request_with_timeout("queued", serde_json::json!({}), Duration::from_millis(50))
            .await
            .unwrap_err();
        assert_timeout(err);
        assert!(started.elapsed() < Duration::from_secs(2));
        assert!(!owner.is_finished());
        release_tx.send(()).unwrap();
        assert_eq!(owner.await.unwrap().unwrap(), "owner");
        assert_eq!(
            client
                .request("fresh", serde_json::json!({}))
                .await
                .unwrap(),
            "fresh"
        );
        server.await.unwrap();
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
