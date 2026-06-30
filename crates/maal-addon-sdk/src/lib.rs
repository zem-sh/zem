pub use maal_common::proto_addon_lifecycle as lifecycle;

pub use lifecycle::{
    addon_lifecycle_client::AddonLifecycleClient,
    addon_lifecycle_server::{AddonLifecycle, AddonLifecycleServer},
    addon_stream_client::AddonStreamClient,
    addon_stream_server::{AddonStream, AddonStreamServer},
    AppEventRequest, AttachEvent, AttachResponse, BlurEvent, CommandRequest, CommandResponse,
    CreateEvent, CreateResponse, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent,
    SubscribeRequest,
};

pub use tonic::{Request, Response, Status, Streaming};
pub use async_trait::async_trait;

use maal_common::proto_addon_db::addon_db_client::AddonDbClient;
use maal_common::proto_addon_db::{
    AppendDataRequest, GetDataRequest, GetPaneExtraRequest, NotifyRequest,
    SetPaneCwdRequest, SetPaneExtraRequest, SetStatusRequest,
};

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use tokio::sync::Mutex;

enum ClientState {
    Disconnected { endpoint: String },
    Connected(AddonDbClient<tonic::transport::Channel>),
}

#[derive(Clone)]
pub struct AddonContext {
    state: Arc<Mutex<ClientState>>,
    pane_id: i32,
    addon_id: String,
    pub payload: Vec<u8>,
}

impl AddonContext {
    pub fn new(db_endpoint: &str, pane_id: i32, addon_id: &str) -> Self {
        Self {
            state: Arc::new(Mutex::new(ClientState::Disconnected {
                endpoint: db_endpoint.to_string(),
            })),
            pane_id,
            addon_id: addon_id.to_string(),
            payload: Vec::new(),
        }
    }

    pub fn set_pane_id(&mut self, pane_id: i32) {
        self.pane_id = pane_id;
    }

    pub fn pane_id(&self) -> i32 {
        self.pane_id
    }

    pub fn payload<T: serde::de::DeserializeOwned>(&self) -> Result<T, String> {
        serde_json::from_slice(&self.payload)
            .map_err(|e| format!("failed to deserialize payload: {}", e))
    }

    pub fn set_addon_id(&mut self, addon_id: &str) {
        self.addon_id = addon_id.to_string();
    }

    async fn client(&self) -> anyhow::Result<tokio::sync::MutexGuard<'_, ClientState>> {
        let mut state = self.state.lock().await;
        if let ClientState::Disconnected { endpoint } = &*state {
            let path = endpoint
                .strip_prefix("unix://")
                .unwrap_or(endpoint);
            let channel = connect_unix(path).await?;
            *state = ClientState::Connected(AddonDbClient::new(channel));
        }
        Ok(state)
    }

    pub async fn set_status(&mut self, status: &str) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .set_pane_status(SetStatusRequest {
                    pane_id: self.pane_id,
                    status: status.to_string(),
                })
                .await?;
        }
        Ok(())
    }

    pub async fn set_extra_raw(&mut self, extra: &str) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .set_pane_extra(SetPaneExtraRequest {
                    pane_id: self.pane_id,
                    extra: extra.to_string(),
                })
                .await?;
        }
        Ok(())
    }

    pub async fn set_extra(&mut self, extra: &serde_json::Value) -> anyhow::Result<()> {
        self.set_extra_raw(&extra.to_string()).await
    }

    pub async fn get_extra(&mut self) -> anyhow::Result<String> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            let resp = client
                .get_pane_extra(GetPaneExtraRequest {
                    pane_id: self.pane_id,
                })
                .await?
                .into_inner();
            Ok(resp.extra)
        } else {
            Ok(String::new())
        }
    }

    pub async fn get_extra_json(&mut self) -> anyhow::Result<serde_json::Value> {
        let raw = self.get_extra().await?;
        Ok(serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null))
    }

    pub async fn set_cwd(&mut self, cwd: &str) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .set_pane_cwd(SetPaneCwdRequest {
                    pane_id: self.pane_id,
                    cwd: cwd.to_string(),
                })
                .await?;
        }
        Ok(())
    }

    pub async fn append_data(&mut self, kind: &str, data: &[u8]) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .append_data(AppendDataRequest {
                    addon_id: self.addon_id.clone(),
                    pane_id: Some(self.pane_id),
                    kind: kind.to_string(),
                    data: data.to_vec(),
                })
                .await?;
        }
        Ok(())
    }

    pub async fn get_data(&mut self, kind: &str) -> anyhow::Result<Vec<u8>> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            let resp = client
                .get_data(GetDataRequest {
                    addon_id: self.addon_id.clone(),
                    pane_id: Some(self.pane_id),
                    kind: kind.to_string(),
                    from_seq: 0,
                    limit: 0,
                })
                .await?
                .into_inner();

            let mut data = Vec::new();
            let mut stream = resp;
            while let Some(row) = stream.message().await? {
                data.extend_from_slice(&row.data);
            }
            Ok(data)
        } else {
            Ok(Vec::new())
        }
    }

    pub async fn notify(
        &mut self,
        title: &str,
        body: &str,
        level: &str,
    ) -> anyhow::Result<()> {
        let mut state = self.client().await?;
        if let ClientState::Connected(ref mut client) = *state {
            client
                .notify(NotifyRequest {
                    pane_id: self.pane_id,
                    title: title.to_string(),
                    body: body.to_string(),
                    level: level.to_string(),
                })
                .await?;
        }
        Ok(())
    }
}

async fn connect_unix(path: &str) -> anyhow::Result<tonic::transport::Channel> {
    use tokio::net::UnixStream;
    use tonic::transport::Endpoint;

    let path = path.to_owned();
    let channel = Endpoint::try_from("http://localhost")
        .expect("valid endpoint")
        .connect_with_connector(tower::service_fn(move |_: tonic::transport::Uri| {
            let path = path.clone();
            async move {
                let stream = UnixStream::connect(path).await?;
                Ok::<_, std::io::Error>(hyper_util::rt::TokioIo::new(stream))
            }
        }))
        .await?;
    Ok(channel)
}

// ---------------------------------------------------------------------------
// Command, Pane, Addon, serve()
// ---------------------------------------------------------------------------

pub type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send>>;

pub type CommandHandler = Arc<dyn Fn(Option<&str>, &mut AddonContext) -> BoxFuture<Result<serde_json::Value, String>> + Send + Sync>;

pub struct Command {
    pub name: String,
    pub description: String,
    pub(crate) handler: CommandHandler,
}

impl Command {
    pub fn new<F, Fut>(name: &str, f: F) -> Self
    where
        F: Fn(Option<&str>, &mut AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        Self {
            name: name.to_string(),
            description: String::new(),
            handler: Arc::new(move |pane, ctx| Box::pin(f(pane, ctx))),
        }
    }

    pub fn description(mut self, desc: &str) -> Self {
        self.description = desc.to_string();
        self
    }
}

// ---------------------------------------------------------------------------
// Event handler for global application events
// ---------------------------------------------------------------------------

pub type AppEventHandler = Arc<dyn Fn(serde_json::Value, &mut AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync>;

pub struct Event {
    pub event_type: String,
    pub(crate) handler: AppEventHandler,
}

impl Event {
    pub fn on<T, F, Fut>(event_type: &str, f: F) -> Self
    where
        T: serde::de::DeserializeOwned + Send + 'static,
        F: Fn(T, &mut AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        let f = Arc::new(f);
        Self {
            event_type: event_type.to_string(),
            handler: Arc::new(move |payload, ctx| {
                let f = Arc::clone(&f);
                match serde_json::from_value(payload) {
                    Ok(parsed) => Box::pin(f(parsed, ctx)),
                    Err(e) => Box::pin(async move { Err(format!("failed to deserialize event payload: {}", e)) }),
                }
            }),
        }
    }
}

// ---------------------------------------------------------------------------
// Lifecycle handlers for streaming panes
// ---------------------------------------------------------------------------

pub type OnCreate = Arc<dyn Fn(i32, &str, &mut AddonContext) -> BoxFuture<Result<serde_json::Value, String>> + Send + Sync>;
pub type OnDestroy = Arc<dyn Fn(i32, &str, &mut AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync>;
pub type OnAttach = Arc<dyn Fn(i32, &mut AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync>;
pub type SubscribeOutput = Arc<dyn Fn(i32, &mut AddonContext) -> BoxFuture<Result<tokio::sync::mpsc::Receiver<Result<lifecycle::OutputEvent, Status>>, String>> + Send + Sync>;

pub struct Pane {
    pub name: String,
    pub collection: Option<String>,
    pub commands: Vec<Command>,
    pub(crate) on_create: Option<OnCreate>,
    pub(crate) on_destroy: Option<OnDestroy>,
    pub(crate) on_attach: Option<OnAttach>,
    pub(crate) subscribe_output: Option<SubscribeOutput>,
}

impl Pane {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            collection: None,
            commands: Vec::new(),
            on_create: None,
            on_destroy: None,
            on_attach: None,
            subscribe_output: None,
        }
    }

    pub fn collection(mut self, collection: &str) -> Self {
        self.collection = Some(collection.to_string());
        self
    }

    pub fn command(mut self, cmd: Command) -> Self {
        self.commands.push(cmd);
        self
    }

    pub fn on_create<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &str, &mut AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        self.on_create = Some(Arc::new(move |pane_id, cwd, ctx| Box::pin(f(pane_id, cwd, ctx))));
        self
    }

    pub fn on_destroy<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &str, &mut AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        self.on_destroy = Some(Arc::new(move |pane_id, reason, ctx| Box::pin(f(pane_id, reason, ctx))));
        self
    }

    pub fn on_attach<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &mut AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        self.on_attach = Some(Arc::new(move |pane_id, ctx| Box::pin(f(pane_id, ctx))));
        self
    }

    pub fn subscribe_output<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &mut AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<tokio::sync::mpsc::Receiver<Result<lifecycle::OutputEvent, Status>>, String>> + Send + 'static,
    {
        self.subscribe_output = Some(Arc::new(move |pane_id, ctx| Box::pin(f(pane_id, ctx))));
        self
    }
}

pub struct Addon {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub min_maal_version: String,
    pub platforms: Vec<String>,
    pub panes: Vec<Pane>,
    pub global_commands: Vec<Command>,
    pub app_events: Vec<Event>,
}

impl Addon {
    pub fn new() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            version: "1.0.0".to_string(),
            description: String::new(),
            author: String::new(),
            min_maal_version: "0.1.0".to_string(),
            platforms: vec!["macos".into(), "linux".into()],
            panes: Vec::new(),
            global_commands: Vec::new(),
            app_events: Vec::new(),
        }
    }

    pub fn id(mut self, id: &str) -> Self { self.id = id.to_string(); self }
    pub fn name(mut self, name: &str) -> Self { self.name = name.to_string(); self }
    pub fn version(mut self, v: &str) -> Self { self.version = v.to_string(); self }
    pub fn description(mut self, d: &str) -> Self { self.description = d.to_string(); self }
    pub fn author(mut self, a: &str) -> Self { self.author = a.to_string(); self }
    pub fn min_maal_version(mut self, v: &str) -> Self { self.min_maal_version = v.to_string(); self }

    pub fn platform(mut self, p: &str) -> Self {
        self.platforms.push(p.to_string());
        self
    }

    pub fn pane(mut self, pane: Pane) -> Self {
        self.panes.push(pane);
        self
    }

    pub fn command(mut self, cmd: Command) -> Self {
        self.global_commands.push(cmd);
        self
    }

    pub fn event(mut self, event: Event) -> Self {
        self.app_events.push(event);
        self
    }
}

// ---------------------------------------------------------------------------
// DefaultLifecycle (internal)
// ---------------------------------------------------------------------------

struct PaneLifecycle {
    on_create: Option<OnCreate>,
    on_destroy: Option<OnDestroy>,
    on_attach: Option<OnAttach>,
    subscribe_output: Option<SubscribeOutput>,
}

impl Clone for PaneLifecycle {
    fn clone(&self) -> Self {
        Self {
            on_create: self.on_create.clone(),
            on_destroy: self.on_destroy.clone(),
            on_attach: self.on_attach.clone(),
            subscribe_output: self.subscribe_output.clone(),
        }
    }
}

struct DefaultLifecycle {
    commands: HashMap<String, CommandHandler>,
    pane_lifecycle: HashMap<String, PaneLifecycle>,
    pane_collections: HashMap<String, String>,
    app_events: HashMap<String, AppEventHandler>,
    ctx: Arc<Mutex<AddonContext>>,
    panes: Arc<Mutex<HashMap<i32, String>>>,
}

impl Clone for DefaultLifecycle {
    fn clone(&self) -> Self {
        Self {
            commands: self.commands.clone(),
            pane_lifecycle: self.pane_lifecycle.clone(),
            pane_collections: self.pane_collections.clone(),
            app_events: self.app_events.clone(),
            ctx: Arc::clone(&self.ctx),
            panes: Arc::clone(&self.panes),
        }
    }
}

#[async_trait]
impl AddonLifecycle for DefaultLifecycle {
    type ExecuteCommandStream =
        Pin<Box<dyn tokio_stream::Stream<Item = Result<CommandResponse, Status>> + Send>>;

    async fn on_create(&self, request: Request<CreateEvent>) -> Result<Response<CreateResponse>, Status> {
        let req = request.into_inner();
        tracing::info!("on_create pane {}", req.pane_id);
        let collection = self.pane_collections.get(&req.pane).cloned().unwrap_or_default();
        { self.panes.lock().await.insert(req.pane_id, req.pane.clone()); }
        {
            let mut ctx = self.ctx.lock().await;
            ctx.set_pane_id(req.pane_id);
            if let Some(lifecycle) = self.pane_lifecycle.get(&req.pane) {
                if let Some(ref on_create) = lifecycle.on_create {
                    on_create(req.pane_id, &req.cwd, &mut ctx).await
                        .map_err(|e| Status::internal(e))?;
                }
            }
        }
        Ok(Response::new(CreateResponse { extra: String::new(), collection }))
    }

    async fn on_attach(&self, request: Request<AttachEvent>) -> Result<Response<AttachResponse>, Status> {
        let req = request.into_inner();
        tracing::info!("on_attach pane {}", req.pane_id);
        // Re-register pane_id → pane_name (removed by on_destroy)
        { self.panes.lock().await.insert(req.pane_id, req.pane.clone()); }
        let pane_name = req.pane.clone();
        {
            let mut ctx = self.ctx.lock().await;
            ctx.set_pane_id(req.pane_id);
            if let Some(lifecycle) = self.pane_lifecycle.get(&pane_name) {
                if let Some(ref on_attach) = lifecycle.on_attach {
                    on_attach(req.pane_id, &mut ctx).await
                        .map_err(|e| Status::internal(e))?;
                }
            }
        }
        Ok(Response::new(AttachResponse { extra: String::new() }))
    }

    async fn on_destroy(&self, request: Request<DestroyEvent>) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        tracing::info!("on_destroy pane {} ({})", req.pane_id, req.reason);
        let pane_name = {
            let mut panes = self.panes.lock().await;
            panes.remove(&req.pane_id).unwrap_or_default()
        };
        {
            let mut ctx = self.ctx.lock().await;
            if let Some(lifecycle) = self.pane_lifecycle.get(&pane_name) {
                if let Some(ref on_destroy) = lifecycle.on_destroy {
                    on_destroy(req.pane_id, &req.reason, &mut ctx).await
                        .map_err(|e| Status::internal(e))?;
                }
            }
        }
        Ok(Response::new(()))
    }

    async fn on_resize(&self, _: Request<ResizeEvent>) -> Result<Response<()>, Status> { Ok(Response::new(())) }
    async fn on_focus(&self, _: Request<FocusEvent>) -> Result<Response<()>, Status> { Ok(Response::new(())) }
    async fn on_blur(&self, _: Request<BlurEvent>) -> Result<Response<()>, Status> { Ok(Response::new(())) }

    async fn on_app_event(&self, request: Request<AppEventRequest>) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let payload: serde_json::Value = serde_json::from_slice(&req.payload)
            .unwrap_or(serde_json::Value::Null);
        let mut ctx = self.ctx.lock().await;
        if let Some(handler) = self.app_events.get(&req.event_type) {
            handler(payload, &mut ctx).await
                .map_err(|e| Status::internal(e))?;
        }
        Ok(Response::new(()))
    }

    async fn execute_command(&self, request: Request<CommandRequest>) -> Result<Response<Self::ExecuteCommandStream>, Status> {
        let req = request.into_inner();
        { self.ctx.lock().await.set_pane_id(req.pane_id); }

        let pane = if req.pane.is_empty() {
            return Err(Status::invalid_argument("pane is required"));
        } else {
            Some(req.pane.as_str())
        };

        let key = format!("{}.{}", req.pane, req.command);
        let handler = self.commands.get(&key)
            .ok_or_else(|| Status::invalid_argument(format!("unknown command: {}.{}", req.pane, req.command)))?;

        let mut ctx_clone = {
            let mut ctx = self.ctx.lock().await;
            ctx.set_pane_id(req.pane_id);
            ctx.payload = req.payload;
            ctx.clone()
        };
        let result = match handler(pane, &mut ctx_clone).await {
            Ok(v) => v,
            Err(e) => {
                let response = CommandResponse { is_final: true, payload: Vec::new(), error: e };
                let (tx, rx) = tokio::sync::mpsc::channel(1);
                let _ = tx.send(Ok(response)).await;
                return Ok(Response::new(Box::pin(tokio_stream::wrappers::ReceiverStream::new(rx))));
            }
        };

        let response = CommandResponse { is_final: true, payload: serde_json::to_vec(&result).unwrap_or_default(), error: String::new() };
        let (tx, rx) = tokio::sync::mpsc::channel(1);
        let _ = tx.send(Ok(response)).await;
        Ok(Response::new(Box::pin(tokio_stream::wrappers::ReceiverStream::new(rx))))
    }
}

#[tonic::async_trait]
impl AddonStream for DefaultLifecycle {
    type SubscribeOutputStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<lifecycle::OutputEvent, Status>> + Send>>;

    async fn subscribe_output(
        &self,
        request: Request<lifecycle::SubscribeRequest>,
    ) -> Result<Response<Self::SubscribeOutputStream>, Status> {
        let req = request.into_inner();
        let pane_name = {
            let panes = self.panes.lock().await;
            panes.get(&req.pane_id).cloned().unwrap_or_default()
        };

        let mut ctx = self.ctx.lock().await;
        if let Some(lifecycle) = self.pane_lifecycle.get(&pane_name) {
            if let Some(ref subscribe) = lifecycle.subscribe_output {
                let rx = subscribe(req.pane_id, &mut ctx).await
                    .map_err(|e| Status::internal(e))?;
                return Ok(Response::new(Box::pin(tokio_stream::wrappers::ReceiverStream::new(rx))));
            }
        }
        Err(Status::unimplemented("subscribe_output not implemented"))
    }
}

// ---------------------------------------------------------------------------
// serve()
// ---------------------------------------------------------------------------

pub async fn init(addon: Addon) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    // Check for --generate-manifest flag
    if std::env::args().any(|a| a == "--generate-manifest") {
        println!("{}", generate_manifest(&addon));
        std::process::exit(0);
    }

    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")))
        .init();

    let socket_path = std::env::var("ADDON_SOCKET").expect("ADDON_SOCKET not set");
    let db_endpoint = std::env::var("ADDON_DB_ENDPOINT").unwrap_or_default();

    // Generate manifest from code
    let addon_dir = std::env::var("ADDON_DIR").unwrap_or_else(|_| ".".to_string());
    let manifest_path = std::path::PathBuf::from(&addon_dir).join("manifest.toml");
    let manifest = generate_manifest(&addon);
    if let Some(parent) = manifest_path.parent() { std::fs::create_dir_all(parent)?; }
    std::fs::write(&manifest_path, &manifest)?;
    tracing::info!("Generated manifest at {}", manifest_path.display());

    let ctx = AddonContext::new(&db_endpoint, 0, &addon.id);

    let mut commands = HashMap::new();
    let mut pane_lifecycle = HashMap::new();
    let mut pane_collections = HashMap::new();
    let mut app_events = HashMap::new();
    let mut has_streaming = false;

    // Register global commands
    for cmd in &addon.global_commands {
        commands.insert(cmd.name.clone(), cmd.handler.clone());
    }

    // Register app event handlers
    for event in &addon.app_events {
        app_events.insert(event.event_type.clone(), event.handler.clone());
    }

    // Register pane commands and lifecycle
    for pane in &addon.panes {
        for cmd in &pane.commands {
            commands.insert(format!("{}.{}", pane.name, cmd.name), cmd.handler.clone());
        }
        if let Some(ref collection) = pane.collection {
            pane_collections.insert(pane.name.clone(), collection.clone());
        }
        if pane.on_create.is_some() || pane.on_destroy.is_some() || pane.subscribe_output.is_some() {
            has_streaming = true;
        }
        pane_lifecycle.insert(pane.name.clone(), PaneLifecycle {
            on_create: pane.on_create.clone(),
            on_destroy: pane.on_destroy.clone(),
            on_attach: pane.on_attach.clone(),
            subscribe_output: pane.subscribe_output.clone(),
        });
    }

    let lifecycle = DefaultLifecycle {
        commands,
        pane_lifecycle,
        pane_collections,
        app_events,
        ctx: Arc::new(Mutex::new(ctx)),
        panes: Arc::new(Mutex::new(HashMap::new())),
    };

    let svc = AddonLifecycleServer::new(lifecycle.clone());
    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);

    tracing::info!("Addon '{}' listening on {}", addon.name, socket_path);

    if has_streaming {
        let stream_svc = AddonStreamServer::new(lifecycle);
        tonic::transport::Server::builder()
            .add_service(svc)
            .add_service(stream_svc)
            .serve_with_incoming(stream)
            .await?;
    } else {
        tonic::transport::Server::builder()
            .add_service(svc)
            .serve_with_incoming(stream)
            .await?;
    }

    Ok(())
}

fn generate_manifest(addon: &Addon) -> String {
    let platforms = addon.platforms.iter().map(|p| format!("\"{}\"", p)).collect::<Vec<_>>().join(", ");
    let mut toml = format!(
        "id               = \"{}\"\nname             = \"{}\"\nversion          = \"{}\"\ndescription      = \"{}\"\nauthor           = \"{}\"\nmin_maal_version = \"{}\"\nplatforms        = [{}]\n",
        addon.id, addon.name, addon.version, addon.description, addon.author, addon.min_maal_version, platforms,
    );

    for cmd in &addon.global_commands {
        toml.push_str(&format!("\n[[command]]\nname = \"{}\"\ndescription = \"{}\"\n", cmd.name, cmd.description));
    }

    for pane in &addon.panes {
        toml.push_str(&format!("\n[[pane]]\nname = \"{}\"\n", pane.name));
        if let Some(ref collection) = pane.collection {
            toml.push_str(&format!("collection = \"{}\"\n", collection));
        }
        for cmd in &pane.commands {
            toml.push_str(&format!("\n[[pane.command]]\nname = \"{}\"\ndescription = \"{}\"\n", cmd.name, cmd.description));
        }
    }

    for event in &addon.app_events {
        toml.push_str(&format!("\n[[event]]\ntype = \"{}\"\n", event.event_type));
    }

    toml
}
