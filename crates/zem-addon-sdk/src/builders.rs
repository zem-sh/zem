use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use tokio::sync::mpsc;

use crate::context::AddonContext;
use crate::serve::{ServeHandler, ServeRequest, ServeResponse};
use zem_addon_protocol::{AddonError, OutputEvent};

// ---------------------------------------------------------------------------
// Type aliases (internal) — all take &AddonContext, never &mut
// ---------------------------------------------------------------------------

pub(crate) type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send>>;

/// Request context passed to pane queries and mutations.
#[derive(Debug)]
pub struct OperationRequest<'a> {
    /// Present only when the operation targets an existing pane instance.
    pub pane_id: Option<i32>,
    pub pane: &'a str,
    /// The resolved session working directory for the pane (pane → tab → session).
    pub cwd: &'a str,
    /// The request payload parsed as JSON, or `null` when not valid JSON.
    pub payload: &'a serde_json::Value,
    /// The raw request payload bytes (for non-JSON payloads like terminal input).
    pub raw: &'a [u8],
    /// Trusted host metadata, independent of the caller-supplied payload.
    pub context: &'a zem_addon_protocol::ExecutionContext,
}

/// Request context passed to pane-independent queries and mutations.
#[derive(Debug)]
pub struct BackendRequest<'a> {
    /// Effective session cwd for session-scoped operations; empty otherwise.
    pub cwd: &'a str,
    /// The request payload parsed as JSON, or `null` when not valid JSON.
    pub payload: &'a serde_json::Value,
    /// The raw request payload bytes.
    pub raw: &'a [u8],
    /// Trusted host metadata, independent of the caller-supplied payload.
    pub context: &'a zem_addon_protocol::ExecutionContext,
}

/// Request context passed to a global status item.
#[derive(Debug)]
pub struct StatusRequest<'a> {
    pub pane_id: Option<i32>,
    pub cwd: &'a str,
    pub payload: &'a serde_json::Value,
    pub raw: &'a [u8],
    /// Trusted host metadata, independent of the caller-supplied payload.
    pub context: &'a zem_addon_protocol::ExecutionContext,
}

pub(crate) type OperationHandler = Arc<
    dyn Fn(&OperationRequest, &AddonContext) -> BoxFuture<Result<serde_json::Value, AddonError>>
        + Send
        + Sync,
>;

pub(crate) type BackendOperationHandler = Arc<
    dyn Fn(&BackendRequest, &AddonContext) -> BoxFuture<Result<serde_json::Value, AddonError>>
        + Send
        + Sync,
>;
pub(crate) type StatusHandler = Arc<
    dyn Fn(&StatusRequest, &AddonContext) -> BoxFuture<Result<StatusExecuteResponse, AddonError>>
        + Send
        + Sync,
>;
pub(crate) type InputHandler = Arc<
    dyn Fn(&OperationRequest, &AddonContext) -> BoxFuture<Result<(), AddonError>> + Send + Sync,
>;

pub(crate) type AppEventHandler = Arc<
    dyn Fn(&serde_json::Value, &AddonContext) -> BoxFuture<Result<(), AddonError>> + Send + Sync,
>;

pub(crate) type OnCreate = Arc<
    dyn Fn(i32, &str, &serde_json::Value, &AddonContext) -> BoxFuture<Result<(), AddonError>>
        + Send
        + Sync,
>;
pub(crate) type OnDestroy =
    Arc<dyn Fn(i32, &str, &AddonContext) -> BoxFuture<Result<(), AddonError>> + Send + Sync>;
pub(crate) type OnResize = Arc<
    dyn Fn(i32, u16, u16, u16, u16, &AddonContext) -> BoxFuture<Result<(), AddonError>>
        + Send
        + Sync,
>;
pub(crate) type SubscribeOutput = Arc<
    dyn Fn(i32, &AddonContext) -> BoxFuture<Result<mpsc::Receiver<OutputEvent>, AddonError>>
        + Send
        + Sync,
>;

pub(crate) type LayoutHandler = Arc<
    dyn Fn(&serde_json::Value, &AddonContext) -> BoxFuture<Result<serde_json::Value, AddonError>>
        + Send
        + Sync,
>;

/// A layout engine contributed by an addon. The host owns pane ids and
/// persistence; the engine owns the tab document.
#[derive(Clone)]
pub struct Layout {
    pub name: String,
    pub title: String,
    pub(crate) on_init: Option<LayoutHandler>,
    pub(crate) on_apply: Option<LayoutHandler>,
    pub(crate) on_place: Option<LayoutHandler>,
    pub(crate) on_remove: Option<LayoutHandler>,
    pub(crate) on_present: Option<LayoutHandler>,
}

impl Layout {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            title: String::new(),
            on_init: None,
            on_apply: None,
            on_place: None,
            on_remove: None,
            on_present: None,
        }
    }

    pub fn title(mut self, title: &str) -> Self {
        self.title = title.to_string();
        self
    }

    fn handler<F, Fut>(f: F) -> LayoutHandler
    where
        F: Fn(&serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        Arc::new(move |params, ctx| Box::pin(f(params, ctx)))
    }

    pub fn on_init<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.on_init = Some(Self::handler(f));
        self
    }

    pub fn on_apply<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.on_apply = Some(Self::handler(f));
        self
    }

    pub fn on_place<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.on_place = Some(Self::handler(f));
        self
    }

    pub fn on_remove<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.on_remove = Some(Self::handler(f));
        self
    }

    pub fn on_present<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.on_present = Some(Self::handler(f));
        self
    }
}

// ---------------------------------------------------------------------------
// OperationKind distinguishes read-only queries from mutating mutations.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OperationKind {
    Query,
    Mutation,
}

impl OperationKind {
    pub fn as_str(self) -> &'static str {
        match self {
            OperationKind::Query => "query",
            OperationKind::Mutation => "mutation",
        }
    }
}

/// Where a top-level add-on operation runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum OperationScope {
    Server,
    Session,
}

impl OperationScope {
    pub fn as_str(self) -> &'static str {
        match self {
            OperationScope::Server => "server",
            OperationScope::Session => "session",
        }
    }
}

/// Input control a client should render for an operation parameter.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OperationParamType {
    String,
    Textarea,
    Number,
    Integer,
    Boolean,
    Select,
    Path,
}

impl OperationParamType {
    pub fn as_str(self) -> &'static str {
        match self {
            OperationParamType::String => "string",
            OperationParamType::Textarea => "textarea",
            OperationParamType::Number => "number",
            OperationParamType::Integer => "integer",
            OperationParamType::Boolean => "boolean",
            OperationParamType::Select => "select",
            OperationParamType::Path => "path",
        }
    }
}

/// One selectable option of a `select` operation parameter.
#[derive(Debug, Clone)]
pub struct OperationParamChoice {
    pub value: String,
    pub label: String,
}

/// Declarative input description for an operation parameter. The host forwards
/// it to clients, which may render a form instead of a raw JSON editor; the
/// addon handler still receives the payload as JSON.
#[derive(Debug, Clone)]
pub struct OperationParam {
    pub name: String,
    pub param_type: OperationParamType,
    pub title: String,
    pub description: String,
    pub required: bool,
    /// Default value encoded as a string (`"true"`/`"false"` for booleans).
    pub default_value: String,
    pub placeholder: String,
    pub choices: Vec<OperationParamChoice>,
}

impl OperationParam {
    fn new(name: &str, param_type: OperationParamType) -> Self {
        Self {
            name: name.to_string(),
            param_type,
            title: String::new(),
            description: String::new(),
            required: false,
            default_value: String::new(),
            placeholder: String::new(),
            choices: Vec::new(),
        }
    }

    pub fn string(name: &str) -> Self {
        Self::new(name, OperationParamType::String)
    }

    pub fn textarea(name: &str) -> Self {
        Self::new(name, OperationParamType::Textarea)
    }

    pub fn number(name: &str) -> Self {
        Self::new(name, OperationParamType::Number)
    }

    pub fn integer(name: &str) -> Self {
        Self::new(name, OperationParamType::Integer)
    }

    pub fn boolean(name: &str) -> Self {
        Self::new(name, OperationParamType::Boolean)
    }

    /// A filesystem path parameter. Clients render a path input with a
    /// directory picker; the value is still sent as a plain string.
    pub fn path(name: &str) -> Self {
        Self::new(name, OperationParamType::Path)
    }

    /// A select parameter. Choices are `(value, label)` pairs.
    pub fn select(name: &str, choices: &[(&str, &str)]) -> Self {
        let mut param = Self::new(name, OperationParamType::Select);
        param.choices = choices
            .iter()
            .map(|(value, label)| OperationParamChoice {
                value: value.to_string(),
                label: if label.is_empty() {
                    value.to_string()
                } else {
                    label.to_string()
                },
            })
            .collect();
        param
    }

    pub fn title(mut self, title: &str) -> Self {
        self.title = title.to_string();
        self
    }

    pub fn description(mut self, description: &str) -> Self {
        self.description = description.to_string();
        self
    }

    pub fn placeholder(mut self, placeholder: &str) -> Self {
        self.placeholder = placeholder.to_string();
        self
    }

    pub fn default_value(mut self, value: &str) -> Self {
        self.default_value = value.to_string();
        self
    }

    /// Mark this parameter as required. Optional by default.
    pub fn required(mut self) -> Self {
        self.required = true;
        self
    }
}

// ---------------------------------------------------------------------------
// Pane operation
// ---------------------------------------------------------------------------

/// An addon-declared collection registered on the server. Unlike a pane's
/// default collection, declaring it here does not make every pane of an addon
/// a member — membership is driven by rules or explicit assignment.
#[derive(Debug, Clone)]
pub struct AddonCollection {
    pub id: String,
    pub name: String,
    /// Whether the collection starts enabled the first time the host
    /// registers it. A user's later toggle is preserved across restarts.
    pub default_enabled: bool,
}

impl AddonCollection {
    pub fn new(id: &str, name: &str) -> Self {
        Self {
            id: id.to_string(),
            name: name.to_string(),
            default_enabled: true,
        }
    }

    pub fn default_enabled(mut self, enabled: bool) -> Self {
        self.default_enabled = enabled;
        self
    }
}

/// A named query or mutation exposed by a pane.
pub struct PaneOperation {
    pub name: String,
    pub kind: OperationKind,
    pub requires_instance: bool,
    pub(crate) handler: OperationHandler,
}

impl PaneOperation {
    fn query<F, Fut>(name: &str, requires_instance: bool, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        Self {
            name: name.to_string(),
            kind: OperationKind::Query,
            requires_instance,
            handler: Arc::new(move |req, ctx| Box::pin(f(req, ctx))),
        }
    }

    fn mutation<F, Fut>(name: &str, requires_instance: bool, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        Self {
            name: name.to_string(),
            kind: OperationKind::Mutation,
            requires_instance,
            handler: Arc::new(move |req, ctx| Box::pin(f(req, ctx))),
        }
    }
}

/// A pane-independent query or mutation declared at the addon level.
pub struct BackendOperation {
    pub name: String,
    pub kind: OperationKind,
    pub scope: OperationScope,
    pub title: String,
    pub description: String,
    pub icon: String,
    pub params: Vec<OperationParam>,
    pub(crate) handler: BackendOperationHandler,
}

impl BackendOperation {
    fn new<F, Fut>(name: &str, kind: OperationKind, scope: OperationScope, f: F) -> Self
    where
        F: Fn(&BackendRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        Self {
            name: name.to_string(),
            kind,
            scope,
            title: String::new(),
            description: String::new(),
            icon: String::new(),
            params: Vec::new(),
            handler: Arc::new(move |req, ctx| Box::pin(f(req, ctx))),
        }
    }

    /// Start a pane-independent read-only query declaration with metadata.
    pub fn query<F, Fut>(name: &str, scope: OperationScope, f: F) -> Self
    where
        F: Fn(&BackendRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        Self::new(name, OperationKind::Query, scope, f)
    }

    /// Start a pane-independent mutation declaration with metadata.
    pub fn mutation<F, Fut>(name: &str, scope: OperationScope, f: F) -> Self
    where
        F: Fn(&BackendRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        Self::new(name, OperationKind::Mutation, scope, f)
    }

    pub fn title(mut self, title: &str) -> Self {
        self.title = title.to_string();
        self
    }

    pub fn description(mut self, description: &str) -> Self {
        self.description = description.to_string();
        self
    }

    pub fn icon(mut self, icon: &str) -> Self {
        self.icon = icon.to_string();
        self
    }

    /// Declare the payload parameters clients should render as form inputs.
    pub fn params(mut self, params: Vec<OperationParam>) -> Self {
        self.params = params;
        self
    }
}

// ---------------------------------------------------------------------------
// Event
// ---------------------------------------------------------------------------

/// A global app event handler.
pub struct Event {
    pub event_type: String,
    pub(crate) handler: AppEventHandler,
}

impl Event {
    /// Register a handler for a global app event (e.g. `cwd_changed`,
    /// `server_stopped`). The payload is deserialized to `T` automatically.
    pub fn on<T, F, Fut>(event_type: &str, f: F) -> Self
    where
        T: serde::de::DeserializeOwned + Send + 'static,
        F: Fn(T, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), AddonError>> + Send + 'static,
    {
        let f = Arc::new(f);
        Self {
            event_type: event_type.to_string(),
            handler: Arc::new(move |payload, ctx| {
                let f = Arc::clone(&f);
                let parsed: Result<T, AddonError> = serde_json::from_value(payload.clone())
                    .map_err(|e| {
                        AddonError::invalid_payload(format!(
                            "failed to deserialize event payload: {}",
                            e
                        ))
                    });
                match parsed {
                    Ok(payload) => Box::pin(f(payload, ctx)),
                    Err(e) => Box::pin(async move { Err(e) }),
                }
            }),
        }
    }
}

// ---------------------------------------------------------------------------
// Pane
// ---------------------------------------------------------------------------

/// A named launch variant of a pane: a preset of launch parameters offered
/// beside the pane in creation menus (a submenu behind the pane row's chevron)
/// and as its own command-palette entry.
///
/// Picking a variant creates a pane of the owning kind with
/// `extra.launch = params` — the same shape the launch dialog and launch
/// presets store — so the addon's own pane code handles the parameters
/// (`on_create` receives them as `extra`, the pane component as `params`).
#[derive(Debug, Clone)]
pub struct PaneVariant {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub params: serde_json::Value,
}

impl PaneVariant {
    pub fn new(id: &str, title: &str) -> Self {
        Self {
            id: id.to_string(),
            title: title.to_string(),
            icon: String::new(),
            description: String::new(),
            params: serde_json::Value::Object(serde_json::Map::new()),
        }
    }

    /// Icon for the variant's menu and palette row, in the client's icon
    /// format (e.g. `nerd:folder-home`). Empty falls back to the pane's icon.
    pub fn icon(mut self, icon: &str) -> Self {
        self.icon = icon.to_string();
        self
    }

    pub fn description(mut self, description: &str) -> Self {
        self.description = description.to_string();
        self
    }

    /// Launch parameters stored under `extra.launch` on the new pane.
    pub fn params(mut self, params: serde_json::Value) -> Self {
        self.params = params;
        self
    }
}

/// A pane type that can be created in a session.
pub struct Pane {
    pub name: String,
    /// Default icon shown for new panes of this kind, in the same format the
    /// client renders (e.g. `nerd:terminal`, `nerd:note-sticky`, `emoji:📝`).
    /// The host stores it on the pane when it is created without an explicit
    /// icon, so the icon survives without the addon manifest. Empty means the
    /// pane has no default icon.
    pub icon: String,
    pub collection: Option<String>,
    pub variants: Vec<PaneVariant>,
    pub queries: Vec<PaneOperation>,
    pub mutations: Vec<PaneOperation>,
    pub(crate) input_handler: Option<InputHandler>,
    pub(crate) serve_handler: Option<ServeHandler>,
    pub(crate) on_create: Option<OnCreate>,
    pub(crate) on_destroy: Option<OnDestroy>,
    pub(crate) on_resize: Option<OnResize>,
    pub(crate) subscribe_output: Option<SubscribeOutput>,
}

impl Pane {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            icon: String::new(),
            collection: None,
            variants: Vec::new(),
            queries: Vec::new(),
            mutations: Vec::new(),
            input_handler: None,
            serve_handler: None,
            on_create: None,
            on_destroy: None,
            on_resize: None,
            subscribe_output: None,
        }
    }

    /// Set the default icon for new panes of this kind, using the client's
    /// icon format (e.g. `nerd:terminal`, `nerd:folder-open`, `emoji:🗂️`).
    /// The host applies it to panes created without an explicit icon.
    pub fn icon(mut self, icon: &str) -> Self {
        self.icon = icon.to_string();
        self
    }

    pub fn collection(mut self, collection: &str) -> Self {
        self.collection = Some(collection.to_string());
        self
    }

    /// Declare a launch variant of this pane. The variant's params are stored
    /// as `extra.launch` on a pane created from it.
    pub fn variant(mut self, variant: PaneVariant) -> Self {
        self.variants.push(variant);
        self
    }

    /// Add a read-only query operation to this pane. The operation requires an
    /// existing pane instance unless declared with [`kind_only_query`](Self::kind_only_query).
    pub fn query<F, Fut>(mut self, name: &str, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.queries.push(PaneOperation::query(name, true, f));
        self
    }

    /// Add a query that only needs the pane kind, not an open pane instance.
    pub fn kind_only_query<F, Fut>(mut self, name: &str, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.queries.push(PaneOperation::query(name, false, f));
        self
    }

    /// Register the private input sink used by host-delivered pane input.
    /// Input is a transport concern, not a user-visible pane mutation.
    pub fn on_input<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), AddonError>> + Send + 'static,
    {
        self.input_handler = Some(Arc::new(move |req, ctx| Box::pin(f(req, ctx))));
        self
    }

    /// Serve the requests a client makes on this pane's local origin.
    ///
    /// A pane that renders in an iframe needs a real HTTP origin to load from,
    /// and the client serving it usually cannot reach the network the pane's
    /// content lives on. The client serves that origin and hands every request
    /// it receives to this handler, exactly as the browser made it: the method,
    /// the path and query, the headers and the body. What a request means — and
    /// what to answer — is this handler's business, so nothing about the pane's
    /// content has to be known by the client or the server.
    ///
    /// The pane's stream belongs to this capability while it is set: a pane
    /// cannot also register [`on_input`](Self::on_input) or
    /// [`subscribe_output`](Self::subscribe_output).
    pub fn serve<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(ServeRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<ServeResponse, String>> + Send + 'static,
    {
        self.serve_handler = Some(Arc::new(move |request, ctx| Box::pin(f(request, ctx))));
        self
    }

    /// Add a mutating operation to this pane. The operation requires an
    /// existing pane instance unless declared with
    /// [`kind_only_mutation`](Self::kind_only_mutation).
    pub fn mutation<F, Fut>(mut self, name: &str, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.mutations.push(PaneOperation::mutation(name, true, f));
        self
    }

    /// Add a mutation that only needs the pane kind, not an open pane instance.
    pub fn kind_only_mutation<F, Fut>(mut self, name: &str, f: F) -> Self
    where
        F: Fn(&OperationRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.mutations.push(PaneOperation::mutation(name, false, f));
        self
    }

    pub fn on_create<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &str, &serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), AddonError>> + Send + 'static,
    {
        self.on_create = Some(Arc::new(move |pane_id, cwd, extra, ctx| {
            Box::pin(f(pane_id, cwd, extra, ctx))
        }));
        self
    }

    pub fn on_destroy<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &str, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), AddonError>> + Send + 'static,
    {
        self.on_destroy = Some(Arc::new(move |pane_id, reason, ctx| {
            Box::pin(f(pane_id, reason, ctx))
        }));
        self
    }

    pub fn on_resize<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, u16, u16, u16, u16, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), AddonError>> + Send + 'static,
    {
        self.on_resize = Some(Arc::new(
            move |pane_id, cols, rows, width_px, height_px, ctx| {
                Box::pin(f(pane_id, cols, rows, width_px, height_px, ctx))
            },
        ));
        self
    }

    pub fn subscribe_output<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<mpsc::Receiver<OutputEvent>, AddonError>> + Send + 'static,
    {
        self.subscribe_output = Some(Arc::new(move |pane_id, ctx| Box::pin(f(pane_id, ctx))));
        self
    }
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/// How the host resolves an `open_pane` action: focus an existing pane of the
/// same kind, always create a new one, or (the default) match by params.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaneBehavior {
    /// Focus the first existing pane of this kind. If none exists, open a new
    /// one. Use for statuses like version-control that should reuse their pane.
    FocusExisting,
    /// Always create a new pane — never reuse an existing one, even if params
    /// match. Use for statuses like "open note" where each note gets its own pane.
    ForceCreate,
}

/// The strictly typed response of a [`Status::on_execute`] handler.
///
/// Status items do not return arbitrary data — the response surface is fixed so
/// the host and client always know exactly what a status can affect. Unknown
/// or malformed fields are rejected at the SDK boundary.
#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct StatusExecuteResponse {
    /// When set, the client opens a new pane of this addon's pane `name`.
    /// The host qualifies it with the addon id to form the pane id.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open_pane: Option<String>,
    /// Optional JSON payload passed to the newly opened pane.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Value>,
    /// How the host should handle an existing pane of this kind.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pane_behavior: Option<PaneBehavior>,
}

impl StatusExecuteResponse {
    /// A status response that opens a new pane of this addon's pane `name`.
    pub fn open_pane(kind: &str) -> Self {
        Self {
            open_pane: Some(kind.to_string()),
            params: None,
            pane_behavior: None,
        }
    }

    /// A status response that opens this addon's pane `name` with a
    /// JSON-serializable payload.
    pub fn open_pane_with_params(kind: &str, params: serde_json::Value) -> Self {
        Self {
            open_pane: Some(kind.to_string()),
            params: Some(params),
            pane_behavior: None,
        }
    }

    /// Reuse the first existing pane of this kind; create only if none exists.
    pub fn focus_existing(mut self) -> Self {
        self.pane_behavior = Some(PaneBehavior::FocusExisting);
        self
    }

    /// Always create a new pane, never reuse an existing one.
    pub fn force_create(mut self) -> Self {
        self.pane_behavior = Some(PaneBehavior::ForceCreate);
        self
    }
}

/// A status item that appears in the addon's status bar.
/// Can be a simple status indicator or a command button with a handler.
pub struct Status {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    /// Whether executing this global UI status requires workspace write access.
    pub requires_write: bool,
    /// Default placement when the status is first enabled (e.g.
    /// `statusbar-left`, `statusbar-right`). Empty means the status is hidden
    /// until the user explicitly places it. The user can always move or hide it
    /// later.
    pub location: String,
    pub(crate) handler: Option<StatusHandler>,
}

impl Status {
    pub fn new(id: &str) -> Self {
        Self {
            id: id.to_string(),
            title: String::new(),
            icon: String::new(),
            description: String::new(),
            requires_write: true,
            location: String::new(),
            handler: None,
        }
    }

    /// Mark this global status as safe for read-only workspace viewers.
    pub fn read_only(mut self) -> Self {
        self.requires_write = false;
        self
    }

    /// Require write access when this global status is executed (the default).
    pub fn requires_write(mut self, requires_write: bool) -> Self {
        self.requires_write = requires_write;
        self
    }

    pub fn title(mut self, title: &str) -> Self {
        self.title = title.to_string();
        self
    }

    pub fn icon(mut self, icon: &str) -> Self {
        self.icon = icon.to_string();
        self
    }

    pub fn description(mut self, desc: &str) -> Self {
        self.description = desc.to_string();
        self
    }

    /// Set the default location where this status should appear when first
    /// enabled (e.g. `"statusbar-left"`, `"statusbar-right"`). The user can
    /// move or hide it afterwards.
    pub fn location(mut self, location: &str) -> Self {
        self.location = location.to_string();
        self
    }

    pub fn on_execute<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&StatusRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<StatusExecuteResponse, AddonError>> + Send + 'static,
    {
        self.handler = Some(Arc::new(move |req, ctx| Box::pin(f(req, ctx))));
        self
    }
}

// ---------------------------------------------------------------------------
// ConfigField — declarative addon settings schema
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct ConfigField {
    pub name: String,
    pub label: String,
    pub field_type: String,
    pub default: String,
    pub description: String,
    /// Pane name this setting belongs to; empty means addon-level.
    pub pane: String,
    /// Accordion section title this setting appears under; empty means General.
    pub section: String,
    /// Optional labelled group inside the section (e.g. one coding agent).
    pub group: String,
    pub choices: Vec<ConfigFieldChoice>,
}

#[derive(Debug, Clone)]
pub struct ConfigFieldChoice {
    pub value: String,
    pub label: String,
}

impl ConfigField {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            label: name.to_string(),
            field_type: "string".to_string(),
            default: String::new(),
            description: String::new(),
            pane: String::new(),
            section: String::new(),
            group: String::new(),
            choices: Vec::new(),
        }
    }

    /// Scope this setting to one of the addon's panes (by pane name). Pane
    /// settings are shown on that pane rather than on the addon itself.
    pub fn pane(mut self, pane: &str) -> Self {
        self.pane = pane.to_string();
        self
    }

    /// Section (accordion) this setting is shown under in the settings UI.
    pub fn section(mut self, section: &str) -> Self {
        self.section = section.to_string();
        self
    }

    /// Group inside the section; grouped fields render together under one
    /// labelled card (e.g. all per-agent detection settings for one agent).
    pub fn group(mut self, group: &str) -> Self {
        self.group = group.to_string();
        self
    }

    pub fn label(mut self, label: &str) -> Self {
        self.label = label.to_string();
        self
    }

    pub fn field_type(mut self, t: &str) -> Self {
        self.field_type = t.to_string();
        self
    }

    pub fn default(mut self, d: &str) -> Self {
        self.default = d.to_string();
        self
    }

    pub fn description(mut self, d: &str) -> Self {
        self.description = d.to_string();
        self
    }

    pub fn choice(mut self, value: &str, label: &str) -> Self {
        self.choices.push(ConfigFieldChoice {
            value: value.to_string(),
            label: label.to_string(),
        });
        self
    }
}

// ---------------------------------------------------------------------------
// Addon
// ---------------------------------------------------------------------------

/// The main addon definition.
pub struct Addon {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    /// Source repository (e.g. `https://github.com/owner/repo`), declared in
    /// the generated manifest.
    pub repository: String,
    pub min_zem_version: String,
    pub min_zem_protocol_version: u32,
    pub platforms: Vec<String>,
    pub required_zem_capabilities: Vec<String>,
    pub panes: Vec<Pane>,
    pub layouts: Vec<Layout>,
    pub collections: Vec<AddonCollection>,
    pub app_events: Vec<Event>,
    pub statuses: Vec<Status>,
    pub config_fields: Vec<ConfigField>,
    pub backend_queries: Vec<BackendOperation>,
    pub backend_mutations: Vec<BackendOperation>,
    pub on_startup: Option<AppEventHandler>,
}

impl Default for Addon {
    fn default() -> Self {
        Self::new()
    }
}

impl Addon {
    pub fn new() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            version: "1.0.0".to_string(),
            description: String::new(),
            author: String::new(),
            repository: String::new(),
            min_zem_version: "0.1.0".to_string(),
            min_zem_protocol_version: 1,
            platforms: vec!["macos".into(), "linux".into()],
            required_zem_capabilities: Vec::new(),
            panes: Vec::new(),
            layouts: Vec::new(),
            collections: Vec::new(),
            app_events: Vec::new(),
            statuses: Vec::new(),
            config_fields: Vec::new(),
            backend_queries: Vec::new(),
            backend_mutations: Vec::new(),
            on_startup: None,
        }
    }

    pub fn id(mut self, id: &str) -> Self {
        self.id = id.to_string();
        self
    }
    pub fn name(mut self, name: &str) -> Self {
        self.name = name.to_string();
        self
    }
    pub fn version(mut self, v: &str) -> Self {
        self.version = v.to_string();
        self
    }
    pub fn description(mut self, d: &str) -> Self {
        self.description = d.to_string();
        self
    }
    pub fn author(mut self, a: &str) -> Self {
        self.author = a.to_string();
        self
    }
    pub fn repository(mut self, url: &str) -> Self {
        self.repository = url.to_string();
        self
    }
    pub fn min_zem_version(mut self, v: &str) -> Self {
        self.min_zem_version = v.to_string();
        self
    }
    pub fn min_zem_protocol_version(mut self, version: u32) -> Self {
        self.min_zem_protocol_version = version;
        self
    }
    pub fn require_zem_capability(mut self, capability: &str) -> Self {
        if !self
            .required_zem_capabilities
            .iter()
            .any(|item| item == capability)
        {
            self.required_zem_capabilities.push(capability.to_string());
        }
        self
    }
    pub fn platform(mut self, p: &str) -> Self {
        self.platforms.push(p.to_string());
        self
    }
    pub fn pane(mut self, pane: Pane) -> Self {
        self.panes.push(pane);
        self
    }

    /// Declare a layout engine. The host addresses it as `<addon id>:<name>`.
    pub fn layout(mut self, layout: Layout) -> Self {
        self.layouts.push(layout);
        self
    }

    /// Declare an addon-managed collection. The collection is registered on
    /// the server under `<addon_id>:<id>` but does NOT default panes into it.
    pub fn collection(mut self, id: &str, name: &str) -> Self {
        self.collections.push(AddonCollection::new(id, name));
        self
    }

    /// Declare an addon-managed collection with an explicit initial enabled
    /// state. The host only uses this default when first registering the
    /// collection; a user's later toggle wins.
    pub fn collection_with_default_enabled(
        mut self,
        id: &str,
        name: &str,
        default_enabled: bool,
    ) -> Self {
        self.collections
            .push(AddonCollection::new(id, name).default_enabled(default_enabled));
        self
    }
    pub fn event(mut self, event: Event) -> Self {
        self.app_events.push(event);
        self
    }
    pub fn status(mut self, status: Status) -> Self {
        self.statuses.push(status);
        self
    }
    pub fn config(mut self, field: ConfigField) -> Self {
        self.config_fields.push(field);
        self
    }

    /// Declare several config fields at once (e.g. a generated settings set).
    pub fn configs(mut self, fields: Vec<ConfigField>) -> Self {
        self.config_fields.extend(fields);
        self
    }

    /// Declare a pane-independent read-only query.
    pub fn query<F, Fut>(mut self, name: &str, scope: OperationScope, f: F) -> Self
    where
        F: Fn(&BackendRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.backend_queries
            .push(BackendOperation::new(name, OperationKind::Query, scope, f));
        self
    }

    /// Declare a pane-independent mutation.
    pub fn mutation<F, Fut>(mut self, name: &str, scope: OperationScope, f: F) -> Self
    where
        F: Fn(&BackendRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, AddonError>> + Send + 'static,
    {
        self.backend_mutations.push(BackendOperation::new(
            name,
            OperationKind::Mutation,
            scope,
            f,
        ));
        self
    }

    /// Declare a pane-independent query or mutation with full metadata and
    /// parameter schema. `Addon::query` and `Addon::mutation` remain the
    /// shorthand for operations without declared inputs.
    pub fn operation(mut self, operation: BackendOperation) -> Self {
        match operation.kind {
            OperationKind::Query => self.backend_queries.push(operation),
            OperationKind::Mutation => self.backend_mutations.push(operation),
        }
        self
    }

    /// Register a startup handler that runs once when the addon initializes.
    pub fn on_startup<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), AddonError>> + Send + 'static,
    {
        self.on_startup = Some(Arc::new(move |_payload, ctx| Box::pin(f(ctx))));
        self
    }
}
