//! A pane's local origin: the requests a client serves for a pane's iframe,
//! handed to the addon that answers them.
//!
//! A pane that renders in an iframe needs a real HTTP origin to load from, and
//! the client serving it usually cannot reach the network the pane's content
//! lives on. The client serves that origin and carries every request it
//! receives here, over the pane's stream; this module decodes them, calls the
//! pane's [`serve`](crate::Pane::serve) handler, and frames the answer back.
//!
//! The client never interprets a request: the method, path and headers arrive
//! as the browser sent them, and the handler decides what they mean.
//!
//! A client may serve several origins for one pane — one per site the pane
//! shows, say, so each keeps the storage a browser would give it. Every request
//! then says which origin it arrived on, and a handler that wants an origin it
//! does not have yet asks for one through [`ServeOrigins::open`].

use std::collections::HashMap;
use std::fmt;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot};
use tokio::task::AbortHandle;
use zem_addon_protocol::serve::{
    self, Decoder, ServeError, ServeOrigin, ServeOriginRequest, ServeRequestHead, ServeResponseHead,
    ServeTunnelOpen, CANCEL, ERROR, ORIGIN, ORIGIN_REQUEST, ORIGIN_STREAM, REQUEST_BODY, REQUEST_END,
    REQUEST_HEAD, RESPONSE_BODY, RESPONSE_END, RESPONSE_HEAD, TUNNEL_CLOSE, TUNNEL_DATA, TUNNEL_OPEN,
    TUNNEL_OPENED,
};
use zem_addon_protocol::OutputEvent;

use crate::builders::BoxFuture;
use crate::context::AddonContext;

/// The most one request body may weigh before the addon refuses it.
const MAX_REQUEST_BODY: usize = 64 * 1024 * 1024;
/// How much of a body goes out in one frame.
const CHUNK_LEN: usize = 64 * 1024;
/// How far a subscriber may fall behind before its events are dropped.
const SUBSCRIBER_QUEUE: usize = 512;
/// How many body chunks may be waiting to be read for one request.
const BODY_QUEUE: usize = 32;
/// How long an addon waits for the client to answer an origin request. A client
/// that is gone, or that cannot serve an origin, must not hold a navigation.
const ORIGIN_TIMEOUT: Duration = Duration::from_secs(5);
/// Where an addon's origin requests number their streams, so one can never be
/// mistaken for a request the client made.
const ORIGIN_REQUEST_BASE: u32 = 1 << 30;

/// What the client asks the pane to serve, as the browser asked for it.
#[derive(Debug, Clone)]
pub struct ServeRequest {
    pub pane_id: i32,
    pub method: String,
    /// The request target on the origin: the path, and the query when there is
    /// one. Never an absolute URL — placing it is the handler's job.
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    /// The origin this request arrived on, `http://127.0.0.1:<port>`.
    pub origin: String,
    /// The key that origin was opened for, when the addon asked for it by key.
    pub key: Option<String>,
    /// The app's text color, for a page the handler renders itself: the iframe
    /// is on this origin, not the app's, so it cannot read the app's colors.
    pub foreground: Option<String>,
    /// The origins this pane's client serves, and a way to ask for another.
    pub origins: ServeOrigins,
}

/// The origins a pane's client serves.
///
/// A client that serves one origin per pane answers every request on it. One
/// that serves several — one per site, so each keeps the storage a browser
/// would give it — hands each request its own origin, and opens another when
/// the handler asks for one.
#[derive(Clone)]
pub struct ServeOrigins {
    session: Option<Arc<ServeSession>>,
}

impl ServeOrigins {
    /// A handle with no client behind it: every [`open`](Self::open) fails. For
    /// an addon that answers without asking for origins of its own.
    pub fn detached() -> Self {
        Self { session: None }
    }

    /// Ask the client to serve an origin for `key`, and answer with it.
    ///
    /// The client decides what a key is worth — whether an origin is kept for
    /// it across sessions, and what it does when it cannot serve one — so an
    /// addon asks for the origin it wants and carries on without it when there
    /// is none. Asking twice for the same key answers with the same origin.
    pub async fn open(&self, key: &str) -> Result<String, String> {
        match &self.session {
            Some(session) => session.open_origin(key).await,
            None => Err("this pane has no client serving origins".to_string()),
        }
    }
}

impl fmt::Debug for ServeOrigins {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ServeOrigins")
    }
}

/// The body of an answer.
pub enum ServeBody {
    /// The whole body, already in memory.
    Bytes(Vec<u8>),
    /// A body that arrives over time. An `Err` ends it where it stands, and
    /// the client sees a truncated body rather than a padded one.
    Stream(mpsc::Receiver<Result<Vec<u8>, String>>),
}

/// What the handler answers with.
pub struct ServeResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: ServeBody,
}

pub(crate) type ServeHandler = Arc<
    dyn Fn(ServeRequest, &AddonContext) -> BoxFuture<Result<ServeResponse, String>> + Send + Sync,
>;

/// Every pane's origin session, keyed by pane id.
pub(crate) struct ServeSessions {
    panes: Mutex<HashMap<i32, Arc<ServeSession>>>,
}

impl ServeSessions {
    pub(crate) fn new() -> Self {
        Self {
            panes: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<i32, Arc<ServeSession>>> {
        self.panes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Start a pane's session. The host subscribes to a pane's output as soon
    /// as `on_create` returns, so the session has to exist by then.
    pub(crate) fn create(&self, pane_id: i32) {
        self.lock()
            .insert(pane_id, Arc::new(ServeSession::new(pane_id)));
    }

    pub(crate) fn remove(&self, pane_id: i32) {
        if let Some(session) = self.lock().remove(&pane_id) {
            session.shutdown();
        }
    }

    pub(crate) async fn input(
        &self,
        pane_id: i32,
        bytes: &[u8],
        handler: &ServeHandler,
        ctx: &AddonContext,
    ) {
        let session = self.lock().get(&pane_id).cloned();
        if let Some(session) = session {
            session.input(bytes, handler, ctx).await;
        }
    }

    pub(crate) fn subscribe(&self, pane_id: i32) -> Option<mpsc::Receiver<OutputEvent>> {
        self.lock().get(&pane_id).map(|session| session.subscribe())
    }
}

/// What a tunnel's loop did in one turn: read from the socket, or take what the
/// client sent. Held as a value so the buffer the read borrowed is free again by
/// the time it is used.
enum Step {
    Read(std::io::Result<usize>),
    Chunk(Option<Vec<u8>>),
}

/// One pane's origin session.
struct ServeSession {
    pane_id: i32,
    origin: Mutex<ServeOrigin>,
    subscribers: Mutex<Vec<mpsc::Sender<OutputEvent>>>,
    /// The body of each request still arriving, by stream.
    streams: Mutex<HashMap<u32, mpsc::Sender<Vec<u8>>>>,
    tasks: Mutex<HashMap<u32, AbortHandle>>,
    decoder: Mutex<Decoder>,
    /// The origin requests the client has not answered yet, by stream.
    origin_requests: Mutex<HashMap<u32, oneshot::Sender<Result<String, String>>>>,
    next_origin_request: AtomicU32,
    /// Set when the client did not answer an origin request at all. A client
    /// that knows nothing about them would otherwise cost every navigation the
    /// whole wait; one that refuses says why, and is asked again.
    origin_unanswered: AtomicBool,
}

impl ServeSession {
    fn new(pane_id: i32) -> Self {
        Self {
            pane_id,
            origin: Mutex::new(ServeOrigin::default()),
            subscribers: Mutex::new(Vec::new()),
            streams: Mutex::new(HashMap::new()),
            tasks: Mutex::new(HashMap::new()),
            decoder: Mutex::new(Decoder::default()),
            origin_requests: Mutex::new(HashMap::new()),
            next_origin_request: AtomicU32::new(0),
            origin_unanswered: AtomicBool::new(false),
        }
    }

    fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
        mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn subscribe(&self) -> mpsc::Receiver<OutputEvent> {
        let (tx, rx) = mpsc::channel(SUBSCRIBER_QUEUE);
        Self::lock(&self.subscribers).push(tx);
        rx
    }

    async fn emit(&self, kind: u8, stream: u32, payload: &[u8]) {
        let frame = serve::encode(kind, stream, payload);
        let senders = Self::lock(&self.subscribers).clone();
        let mut closed = false;
        for sender in senders {
            if sender
                .send(OutputEvent {
                    data: frame.clone(),
                    exited: false,
                })
                .await
                .is_err()
            {
                closed = true;
            }
        }
        if closed {
            Self::lock(&self.subscribers).retain(|sender| !sender.is_closed());
        }
    }

    async fn fail(&self, stream: u32, message: String) {
        let payload = serde_json::to_vec(&ServeError { message }).unwrap_or_default();
        self.emit(ERROR, stream, &payload).await;
    }

    fn finish(&self, stream: u32) {
        Self::lock(&self.streams).remove(&stream);
        Self::lock(&self.tasks).remove(&stream);
    }

    /// Abandon a request the client no longer wants.
    fn abort(&self, stream: u32) {
        Self::lock(&self.streams).remove(&stream);
        let task = Self::lock(&self.tasks).remove(&stream);
        if let Some(task) = task {
            task.abort();
        }
    }

    fn shutdown(&self) {
        for (_, task) in Self::lock(&self.tasks).drain() {
            task.abort();
        }
        Self::lock(&self.streams).clear();
        // Dropping the senders ends every origin request still waiting.
        Self::lock(&self.origin_requests).clear();
    }

    /// Ask the client for an origin to serve `key`, and wait for its answer.
    async fn open_origin(self: &Arc<Self>, key: &str) -> Result<String, String> {
        if self.origin_unanswered.load(Ordering::Relaxed) {
            return Err("the client does not answer origin requests".to_string());
        }
        let stream = ORIGIN_REQUEST_BASE
            + (self.next_origin_request.fetch_add(1, Ordering::Relaxed) % ORIGIN_REQUEST_BASE);
        let (tx, rx) = oneshot::channel();
        Self::lock(&self.origin_requests).insert(stream, tx);

        let payload = match serde_json::to_vec(&ServeOriginRequest {
            key: key.to_string(),
        }) {
            Ok(payload) => payload,
            Err(error) => {
                Self::lock(&self.origin_requests).remove(&stream);
                return Err(format!("cannot ask for an origin: {error}"));
            }
        };
        self.emit(ORIGIN_REQUEST, stream, &payload).await;

        match tokio::time::timeout(ORIGIN_TIMEOUT, rx).await {
            Ok(Ok(answer)) => answer,
            // The pane went away while the client was deciding.
            Ok(Err(_)) => Err("the pane origin closed".to_string()),
            Err(_) => {
                Self::lock(&self.origin_requests).remove(&stream);
                self.origin_unanswered.store(true, Ordering::Relaxed);
                Err("the client did not answer the origin request".to_string())
            }
        }
    }

    async fn input(self: &Arc<Self>, bytes: &[u8], handler: &ServeHandler, ctx: &AddonContext) {
        let frames = Self::lock(&self.decoder).push(bytes);
        for frame in frames {
            match frame.kind {
                ORIGIN => {
                    if let Ok(origin) = serde_json::from_slice::<ServeOrigin>(&frame.payload) {
                        if frame.stream == ORIGIN_STREAM {
                            // What the client is serving, for the requests that
                            // name no origin of their own.
                            *Self::lock(&self.origin) = origin;
                        } else if let Some(waiter) =
                            Self::lock(&self.origin_requests).remove(&frame.stream)
                        {
                            // The answer to an origin this addon asked for.
                            let _ = waiter.send(Ok(origin.origin));
                        }
                    }
                }
                // A client that cannot serve an origin says why on the stream
                // the request went out on.
                ERROR => {
                    if let Some(waiter) =
                        Self::lock(&self.origin_requests).remove(&frame.stream)
                    {
                        let message = serde_json::from_slice::<ServeError>(&frame.payload)
                            .map(|error| error.message)
                            .unwrap_or_else(|_| "the client refused the origin".to_string());
                        let _ = waiter.send(Err(message));
                    }
                }
                REQUEST_HEAD => self.start_request(frame.stream, &frame.payload, handler, ctx),
                REQUEST_BODY => {
                    let sender = Self::lock(&self.streams).get(&frame.stream).cloned();
                    if let Some(sender) = sender {
                        // A body nobody is reading any more is dropped with the
                        // request it belonged to.
                        let _ = sender.send(frame.payload).await;
                    }
                }
                // Dropping the sender ends the body the request task is reading.
                REQUEST_END => {
                    Self::lock(&self.streams).remove(&frame.stream);
                }
                TUNNEL_OPEN => self.start_tunnel(frame.stream, &frame.payload),
                TUNNEL_DATA => {
                    let sender = Self::lock(&self.streams).get(&frame.stream).cloned();
                    if let Some(sender) = sender {
                        // A tunnel's bytes cannot be dropped the way a body can:
                        // what the client sent is part of a stream the far end is
                        // reading, so a full queue waits rather than loses one.
                        let _ = sender.send(frame.payload).await;
                    }
                }
                // The client will send nothing more. Dropping the sender ends the
                // write half; the read half goes on until the far end closes.
                TUNNEL_CLOSE => {
                    Self::lock(&self.streams).remove(&frame.stream);
                }
                CANCEL => self.abort(frame.stream),
                _ => {}
            }
        }
    }

    /// Open a socket to the host the client asked for and pipe it both ways.
    ///
    /// The addon is the side of this pane that can reach the network the pane's
    /// content lives on, so the socket is opened here and not by the client. The
    /// bytes themselves mean nothing to this module: what the client does with
    /// a socket is the client's business, exactly as a request's path is.
    fn start_tunnel(self: &Arc<Self>, stream: u32, payload: &[u8]) {
        let open: ServeTunnelOpen = match serde_json::from_slice(payload) {
            Ok(open) => open,
            Err(error) => {
                let session = Arc::clone(self);
                tokio::spawn(async move {
                    session
                        .fail(stream, format!("malformed tunnel open: {error}"))
                        .await;
                });
                return;
            }
        };

        let (tx, mut rx) = mpsc::channel::<Vec<u8>>(BODY_QUEUE);
        Self::lock(&self.streams).insert(stream, tx);

        let session = Arc::clone(self);
        let task = tokio::spawn(async move {
            let socket = match TcpStream::connect((open.host.as_str(), open.port)).await {
                Ok(socket) => socket,
                Err(error) => {
                    session
                        .fail(
                            stream,
                            format!("cannot reach {}:{}: {error}", open.host, open.port),
                        )
                        .await;
                    session.finish(stream);
                    return;
                }
            };
            // A tunnel carries a handshake's worth of small writes, which Nagle
            // would sit on.
            let _ = socket.set_nodelay(true);
            session.emit(TUNNEL_OPENED, stream, &[]).await;

            let (mut reader, mut writer) = socket.into_split();
            let mut buffer = vec![0u8; CHUNK_LEN];
            // Set once the client has said it will send nothing more: the write
            // half is done and only the read half is left to drain.
            let mut writing = true;
            loop {
                // The read future borrows the buffer for as long as it is
                // pending, so what it produced is matched on once it is done.
                let step = if writing {
                    tokio::select! {
                        read = reader.read(&mut buffer) => Step::Read(read),
                        chunk = rx.recv() => Step::Chunk(chunk),
                    }
                } else {
                    Step::Read(reader.read(&mut buffer).await)
                };
                match step {
                    Step::Read(Ok(0)) | Step::Read(Err(_)) => break,
                    Step::Read(Ok(read)) => {
                        session.emit(TUNNEL_DATA, stream, &buffer[..read]).await;
                    }
                    Step::Chunk(Some(bytes)) => {
                        if writer.write_all(&bytes).await.is_err() {
                            break;
                        }
                    }
                    Step::Chunk(None) => {
                        let _ = writer.shutdown().await;
                        writing = false;
                    }
                }
            }
            session.emit(TUNNEL_CLOSE, stream, &[]).await;
            session.finish(stream);
        });
        Self::lock(&self.tasks).insert(stream, task.abort_handle());
    }

    fn start_request(
        self: &Arc<Self>,
        stream: u32,
        payload: &[u8],
        handler: &ServeHandler,
        ctx: &AddonContext,
    ) {
        let head: ServeRequestHead = match serde_json::from_slice(payload) {
            Ok(head) => head,
            Err(error) => {
                let session = Arc::clone(self);
                tokio::spawn(async move {
                    session
                        .fail(stream, format!("malformed request head: {error}"))
                        .await;
                });
                return;
            }
        };

        let (body_tx, mut body_rx) = mpsc::channel::<Vec<u8>>(BODY_QUEUE);
        Self::lock(&self.streams).insert(stream, body_tx);

        let session = Arc::clone(self);
        let handler = Arc::clone(handler);
        let ctx = ctx.clone();
        let pane_id = self.pane_id;
        let task = tokio::spawn(async move {
            let mut body = Vec::new();
            while let Some(chunk) = body_rx.recv().await {
                body.extend_from_slice(&chunk);
                if body.len() > MAX_REQUEST_BODY {
                    session
                        .fail(stream, "the request body is too large".to_string())
                        .await;
                    session.finish(stream);
                    return;
                }
            }

            let origin = Self::lock(&session.origin).clone();
            let request = ServeRequest {
                pane_id,
                method: head.method,
                path: head.path,
                headers: head.headers,
                body,
                // A client that serves several origins says which of them the
                // request arrived on; one that serves a single origin says
                // nothing, and the origin it announced is the one.
                origin: head.origin.unwrap_or(origin.origin),
                key: head.key.or(origin.key),
                foreground: origin.foreground,
                origins: ServeOrigins {
                    session: Some(Arc::clone(&session)),
                },
            };

            match handler(request, &ctx).await {
                Ok(response) => {
                    let head = ServeResponseHead {
                        status: response.status,
                        headers: response.headers,
                    };
                    session
                        .emit(
                            RESPONSE_HEAD,
                            stream,
                            &serde_json::to_vec(&head).unwrap_or_default(),
                        )
                        .await;
                    let mut complete = true;
                    match response.body {
                        ServeBody::Bytes(bytes) => {
                            for chunk in bytes.chunks(CHUNK_LEN) {
                                session.emit(RESPONSE_BODY, stream, chunk).await;
                            }
                        }
                        ServeBody::Stream(mut chunks) => {
                            while let Some(chunk) = chunks.recv().await {
                                match chunk {
                                    Ok(bytes) => {
                                        for chunk in bytes.chunks(CHUNK_LEN) {
                                            session.emit(RESPONSE_BODY, stream, chunk).await;
                                        }
                                    }
                                    Err(message) => {
                                        session.fail(stream, message).await;
                                        complete = false;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    if complete {
                        session.emit(RESPONSE_END, stream, &[]).await;
                    }
                }
                Err(message) => session.fail(stream, message).await,
            }
            session.finish(stream);
        });
        Self::lock(&self.tasks).insert(stream, task.abort_handle());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::context::AddonContext;

    fn context() -> AddonContext {
        AddonContext::new("/tmp/zem-addon-sdk-test.sock", "test")
    }

    fn handler(
        answer: impl Fn(ServeRequest) -> Result<ServeResponse, String> + Send + Sync + 'static,
    ) -> ServeHandler {
        Arc::new(move |request, _ctx| {
            let answer = answer(request);
            Box::pin(async move { answer }) as BoxFuture<Result<ServeResponse, String>>
        })
    }

    fn request_head(method: &str, path: &str) -> Vec<u8> {
        request_head_on(method, path, None, None)
    }

    fn request_head_on(
        method: &str,
        path: &str,
        origin: Option<&str>,
        key: Option<&str>,
    ) -> Vec<u8> {
        serde_json::to_vec(&ServeRequestHead {
            method: method.to_string(),
            path: path.to_string(),
            headers: vec![("accept".into(), "text/html".into())],
            origin: origin.map(str::to_string),
            key: key.map(str::to_string),
        })
        .expect("a request head")
    }

    async fn next_frame(rx: &mut mpsc::Receiver<OutputEvent>) -> serve::Frame {
        let event = rx.recv().await.expect("an output event");
        let mut frames = Decoder::default().push(&event.data);
        assert_eq!(frames.len(), 1, "one frame per event");
        frames.remove(0)
    }

    #[tokio::test]
    async fn a_request_is_answered_with_what_the_handler_says() {
        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");

        let handler = handler(|request| {
            assert_eq!(request.pane_id, 7);
            assert_eq!(request.method, "GET");
            assert_eq!(request.path, "/a/b?c=1");
            assert_eq!(request.origin, "http://127.0.0.1:5000");
            assert_eq!(request.foreground.as_deref(), Some("#ffffff"));
            assert_eq!(request.headers, vec![("accept".into(), "text/html".into())]);
            Ok(ServeResponse {
                status: 201,
                headers: vec![("content-type".into(), "text/plain".into())],
                body: ServeBody::Bytes(b"hello".to_vec()),
            })
        });

        let mut input = Vec::new();
        input.extend(serve::encode(
            ORIGIN,
            serve::ORIGIN_STREAM,
            &serde_json::to_vec(&ServeOrigin {
                origin: "http://127.0.0.1:5000".into(),
                foreground: Some("#ffffff".into()),
                key: None,
            })
            .expect("an origin"),
        ));
        input.extend(serve::encode(REQUEST_HEAD, 1, &request_head("GET", "/a/b?c=1")));
        input.extend(serve::encode(REQUEST_END, 1, &[]));
        sessions.input(7, &input, &handler, &context()).await;

        let head = next_frame(&mut output).await;
        assert_eq!(head.kind, RESPONSE_HEAD);
        assert_eq!(head.stream, 1);
        let head: ServeResponseHead = serde_json::from_slice(&head.payload).expect("a head");
        assert_eq!(head.status, 201);
        assert_eq!(
            head.headers,
            vec![("content-type".into(), "text/plain".into())]
        );

        let body = next_frame(&mut output).await;
        assert_eq!(body.kind, RESPONSE_BODY);
        assert_eq!(body.payload, b"hello");
        assert_eq!(next_frame(&mut output).await.kind, RESPONSE_END);
    }

    #[tokio::test]
    async fn a_refused_request_is_answered_with_an_error() {
        let sessions = ServeSessions::new();
        sessions.create(1);
        let mut output = sessions.subscribe(1).expect("a session");

        let handler = handler(|_| Err("no".to_string()));
        let mut input = serve::encode(REQUEST_HEAD, 4, &request_head("GET", "/"));
        input.extend(serve::encode(REQUEST_END, 4, &[]));
        sessions.input(1, &input, &handler, &context()).await;

        let frame = next_frame(&mut output).await;
        assert_eq!(frame.kind, ERROR);
        let error: ServeError = serde_json::from_slice(&frame.payload).expect("an error");
        assert_eq!(error.message, "no");
    }

    #[tokio::test]
    async fn a_malformed_head_never_reaches_the_handler() {
        let sessions = ServeSessions::new();
        sessions.create(1);
        let mut output = sessions.subscribe(1).expect("a session");

        let handler = handler(|_| unreachable!("the handler is never called"));
        sessions
            .input(
                1,
                &serve::encode(REQUEST_HEAD, 2, b"not json"),
                &handler,
                &context(),
            )
            .await;

        let frame = next_frame(&mut output).await;
        assert_eq!(frame.kind, ERROR);
        let error: ServeError = serde_json::from_slice(&frame.payload).expect("an error");
        assert!(error.message.contains("malformed request head"), "{error:?}");
    }

    #[tokio::test]
    async fn a_streamed_body_ends_where_the_handler_stops_it() {
        let sessions = ServeSessions::new();
        sessions.create(1);
        let mut output = sessions.subscribe(1).expect("a session");

        let handler = handler(|_| {
            let (tx, rx) = mpsc::channel(4);
            tokio::spawn(async move {
                let _ = tx.send(Ok(b"half".to_vec())).await;
                let _ = tx.send(Err("cannot read body".to_string())).await;
            });
            Ok(ServeResponse {
                status: 200,
                headers: Vec::new(),
                body: ServeBody::Stream(rx),
            })
        });

        let mut input = serve::encode(REQUEST_HEAD, 9, &request_head("GET", "/big"));
        input.extend(serve::encode(REQUEST_END, 9, &[]));
        sessions.input(1, &input, &handler, &context()).await;

        assert_eq!(next_frame(&mut output).await.kind, RESPONSE_HEAD);
        let body = next_frame(&mut output).await;
        assert_eq!(body.kind, RESPONSE_BODY);
        assert_eq!(body.payload, b"half");
        let error = next_frame(&mut output).await;
        assert_eq!(error.kind, ERROR, "the body stops, it is not padded");
    }

    #[tokio::test]
    async fn a_pane_with_no_session_is_ignored() {
        let sessions = ServeSessions::new();
        let handler = handler(|_| unreachable!("no session, no request"));
        sessions
            .input(3, &serve::encode(REQUEST_HEAD, 1, &request_head("GET", "/")), &handler, &context())
            .await;
        assert!(sessions.subscribe(3).is_none());
    }

    #[tokio::test]
    async fn a_request_says_which_origin_it_arrived_on() {
        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");

        // One pane, two origins: the request names the one it came in on, and
        // the key that origin was opened for.
        let handler = handler(|request| {
            assert_eq!(request.origin, "http://127.0.0.1:6001");
            assert_eq!(request.key.as_deref(), Some("https://example.test"));
            Ok(ServeResponse {
                status: 200,
                headers: Vec::new(),
                body: ServeBody::Bytes(Vec::new()),
            })
        });

        let mut input = serve::encode(
            ORIGIN,
            serve::ORIGIN_STREAM,
            &serde_json::to_vec(&ServeOrigin {
                origin: "http://127.0.0.1:5000".into(),
                foreground: None,
                key: None,
            })
            .expect("an origin"),
        );
        input.extend(serve::encode(
            REQUEST_HEAD,
            1,
            &request_head_on("GET", "/", Some("http://127.0.0.1:6001"), Some("https://example.test")),
        ));
        input.extend(serve::encode(REQUEST_END, 1, &[]));
        sessions.input(7, &input, &handler, &context()).await;

        assert_eq!(next_frame(&mut output).await.kind, RESPONSE_HEAD);
    }

    #[tokio::test]
    async fn an_addon_can_ask_for_an_origin_of_its_own() {
        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");

        let handler: ServeHandler = Arc::new(|request: ServeRequest, _ctx| {
            Box::pin(async move {
                let origin = request.origins.open("https://example.test").await?;
                Ok(ServeResponse {
                    status: 200,
                    headers: Vec::new(),
                    body: ServeBody::Bytes(origin.into_bytes()),
                })
            }) as BoxFuture<Result<ServeResponse, String>>
        });

        let mut input = serve::encode(REQUEST_HEAD, 1, &request_head("GET", "/"));
        input.extend(serve::encode(REQUEST_END, 1, &[]));
        sessions.input(7, &input, &handler, &context()).await;

        // The client is asked for an origin, and answers on the stream the
        // request went out on.
        let asked = next_frame(&mut output).await;
        assert_eq!(asked.kind, ORIGIN_REQUEST);
        let request: ServeOriginRequest =
            serde_json::from_slice(&asked.payload).expect("an origin request");
        assert_eq!(request.key, "https://example.test");

        let answer = serve::encode(
            ORIGIN,
            asked.stream,
            &serde_json::to_vec(&ServeOrigin {
                origin: "http://127.0.0.1:6001".into(),
                foreground: None,
                key: Some("https://example.test".into()),
            })
            .expect("an origin"),
        );
        sessions.input(7, &answer, &handler, &context()).await;

        assert_eq!(next_frame(&mut output).await.kind, RESPONSE_HEAD);
        let body = next_frame(&mut output).await;
        assert_eq!(body.payload, b"http://127.0.0.1:6001");
    }

    #[tokio::test]
    async fn an_origin_the_client_refuses_fails_the_handler() {
        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");

        let handler: ServeHandler = Arc::new(|request: ServeRequest, _ctx| {
            Box::pin(async move {
                // A handler that asks and is refused carries on without one.
                match request.origins.open("https://example.test").await {
                    Ok(_) => Err("the client served an origin".to_string()),
                    Err(message) => Err(message),
                }
            }) as BoxFuture<Result<ServeResponse, String>>
        });

        let mut input = serve::encode(REQUEST_HEAD, 1, &request_head("GET", "/"));
        input.extend(serve::encode(REQUEST_END, 1, &[]));
        sessions.input(7, &input, &handler, &context()).await;

        let asked = next_frame(&mut output).await;
        let refusal = serve::encode(
            ERROR,
            asked.stream,
            &serde_json::to_vec(&ServeError {
                message: "cannot serve an origin for that key".to_string(),
            })
            .expect("an error"),
        );
        sessions.input(7, &refusal, &handler, &context()).await;

        let frame = next_frame(&mut output).await;
        assert_eq!(frame.kind, ERROR);
        let error: ServeError = serde_json::from_slice(&frame.payload).expect("an error");
        assert_eq!(error.message, "cannot serve an origin for that key");
    }

    #[tokio::test]
    async fn an_addon_with_no_client_asks_for_nothing() {
        let origins = ServeOrigins::detached();
        let message = origins.open("https://example.test").await.expect_err("no client");
        assert!(message.contains("no client"), "{message}");
    }

    /// A socket standing in for the host a client asks a tunnel to. It reads
    /// until the client says it will send nothing more, then answers.
    async fn a_site_that_echoes_after_the_client_is_done() -> (u16, tokio::task::JoinHandle<Vec<u8>>)
    {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("a listener");
        let port = listener.local_addr().expect("an address").port();
        let site = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("a connection");
            let mut received = Vec::new();
            socket.read_to_end(&mut received).await.expect("read");
            socket.write_all(b"pong").await.expect("write");
            socket.shutdown().await.ok();
            received
        });
        (port, site)
    }

    fn tunnel_open(host: &str, port: u16) -> Vec<u8> {
        serve::encode(
            TUNNEL_OPEN,
            1,
            &serde_json::to_vec(&ServeTunnelOpen {
                host: host.to_string(),
                port,
            })
            .expect("a tunnel open"),
        )
    }

    #[tokio::test]
    async fn a_tunnel_carries_bytes_both_ways_and_ends_with_the_socket() {
        let (port, site) = a_site_that_echoes_after_the_client_is_done().await;

        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");
        let handler = handler(|_| Err("no requests here".to_string()));

        sessions
            .input(7, &tunnel_open("127.0.0.1", port), &handler, &context())
            .await;
        let opened = next_frame(&mut output).await;
        assert_eq!(opened.kind, TUNNEL_OPENED);
        assert_eq!(opened.stream, 1);

        let mut input = serve::encode(TUNNEL_DATA, 1, b"ping");
        // The client will send nothing more, so the write half ends and the read
        // half is still there to carry the answer.
        input.extend(serve::encode(TUNNEL_CLOSE, 1, &[]));
        sessions.input(7, &input, &handler, &context()).await;

        let data = next_frame(&mut output).await;
        assert_eq!(data.kind, TUNNEL_DATA);
        assert_eq!(data.payload, b"pong");
        assert_eq!(next_frame(&mut output).await.kind, TUNNEL_CLOSE);

        assert_eq!(site.await.expect("the site"), b"ping");
    }

    #[tokio::test]
    async fn a_tunnel_to_a_host_that_cannot_be_reached_is_refused() {
        // A port nothing listens on: bind one, learn its number, let it go.
        let port = {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
                .await
                .expect("a listener");
            listener.local_addr().expect("an address").port()
        };

        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");
        let handler = handler(|_| Err("no requests here".to_string()));

        sessions
            .input(7, &tunnel_open("127.0.0.1", port), &handler, &context())
            .await;

        let frame = next_frame(&mut output).await;
        assert_eq!(frame.kind, ERROR);
        assert_eq!(frame.stream, 1);
        let error: ServeError = serde_json::from_slice(&frame.payload).expect("an error");
        assert!(error.message.contains("cannot reach"), "{}", error.message);
    }

    #[tokio::test]
    async fn a_malformed_tunnel_open_never_reaches_a_socket() {
        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");
        let handler = handler(|_| Err("no requests here".to_string()));

        sessions
            .input(
                7,
                &serve::encode(TUNNEL_OPEN, 1, b"not json"),
                &handler,
                &context(),
            )
            .await;

        let frame = next_frame(&mut output).await;
        assert_eq!(frame.kind, ERROR);
        let error: ServeError = serde_json::from_slice(&frame.payload).expect("an error");
        assert!(error.message.contains("malformed"), "{}", error.message);
    }

    #[tokio::test]
    async fn a_cancelled_tunnel_stops_talking_to_its_socket() {
        let (port, site) = a_site_that_echoes_after_the_client_is_done().await;

        let sessions = ServeSessions::new();
        sessions.create(7);
        let mut output = sessions.subscribe(7).expect("a session");
        let handler = handler(|_| Err("no requests here".to_string()));

        sessions
            .input(7, &tunnel_open("127.0.0.1", port), &handler, &context())
            .await;
        assert_eq!(next_frame(&mut output).await.kind, TUNNEL_OPENED);

        // The client hung up: the socket is dropped, so the site sees its
        // connection end rather than waiting for bytes that will never come.
        sessions
            .input(7, &serve::encode(CANCEL, 1, &[]), &handler, &context())
            .await;
        assert_eq!(site.await.expect("the site"), b"");
    }
}
