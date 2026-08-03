use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use tokio::sync::mpsc;

use crate::context::AddonContext;
use zem_addon_protocol::OutputEvent;

// ---------------------------------------------------------------------------
// Type aliases (internal) — all take &AddonContext, never &mut
// ---------------------------------------------------------------------------

pub(crate) type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send>>;

/// Data for a single command or action invocation.
///
/// Passed to handlers instead of being stashed in the context, so concurrent
/// invocations never share mutable request state.
#[derive(Debug)]
pub struct CommandRequest<'a> {
    pub pane_id: i32,
    pub pane: &'a str,
    /// The resolved project working directory for the pane (pane → tab → project).
    pub cwd: &'a str,
    /// The request payload parsed as JSON, or `null` when not valid JSON.
    pub payload: &'a serde_json::Value,
    /// The raw request payload bytes (for non-JSON payloads like terminal input).
    pub raw: &'a [u8],
}

pub(crate) type CommandHandler = Arc<
    dyn Fn(&CommandRequest, &AddonContext) -> BoxFuture<Result<serde_json::Value, String>> + Send + Sync,
>;

pub(crate) type AppEventHandler = Arc<
    dyn Fn(&serde_json::Value, &AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync,
>;

pub(crate) type OnCreate = Arc<
    dyn Fn(i32, &str, &serde_json::Value, &AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync,
>;
pub(crate) type OnDestroy = Arc<
    dyn Fn(i32, &str, &AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync,
>;
pub(crate) type OnResize = Arc<
    dyn Fn(i32, u16, u16, u16, u16, &AddonContext) -> BoxFuture<Result<(), String>> + Send + Sync,
>;
pub(crate) type SubscribeOutput = Arc<
    dyn Fn(i32, &AddonContext) -> BoxFuture<Result<mpsc::Receiver<OutputEvent>, String>> + Send + Sync,
>;

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

/// A named command that can be executed on a pane.
pub struct Command {
    pub name: String,
    pub read_only: bool,
    pub options: Vec<CommandOption>,
    pub(crate) handler: CommandHandler,
}

#[derive(Debug, Clone)]
pub struct CommandOption {
    pub name: String,
    pub label: String,
    pub option_type: String,
    pub default: String,
    pub choices: Vec<CommandOptionChoice>,
}

#[derive(Debug, Clone)]
pub struct CommandOptionChoice {
    pub value: String,
    pub label: String,
}

impl Command {
    /// Create a read-only command that only fetches data. Read-only commands may
    /// be executed by viewer (read-only) users since they never mutate state.
    pub fn query<F, Fut>(name: &str, f: F) -> Self
    where
        F: Fn(&CommandRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        Self {
            name: name.to_string(),
            read_only: true,
            options: Vec::new(),
            handler: Arc::new(move |req, ctx| Box::pin(f(req, ctx))),
        }
    }

    /// Create a mutating command that changes state. Mutating commands require
    /// write access and are denied for viewer (read-only) users.
    pub fn mutation<F, Fut>(name: &str, f: F) -> Self
    where
        F: Fn(&CommandRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        Self {
            name: name.to_string(),
            read_only: false,
            options: Vec::new(),
            handler: Arc::new(move |req, ctx| Box::pin(f(req, ctx))),
        }
    }

    pub fn option(mut self, opt: CommandOption) -> Self {
        self.options.push(opt);
        self
    }
}

impl CommandOption {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            label: name.to_string(),
            option_type: "string".to_string(),
            default: String::new(),
            choices: Vec::new(),
        }
    }

    pub fn label(mut self, label: &str) -> Self {
        self.label = label.to_string();
        self
    }

    pub fn r#type(mut self, t: &str) -> Self {
        self.option_type = t.to_string();
        self
    }

    pub fn default(mut self, d: &str) -> Self {
        self.default = d.to_string();
        self
    }

    pub fn choice(mut self, value: &str, label: &str) -> Self {
        self.choices.push(CommandOptionChoice {
            value: value.to_string(),
            label: label.to_string(),
        });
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
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        let f = Arc::new(f);
        Self {
            event_type: event_type.to_string(),
            handler: Arc::new(move |payload, ctx| {
                let f = Arc::clone(&f);
                let parsed: Result<T, String> = serde_json::from_value(payload.clone())
                    .map_err(|e| format!("failed to deserialize event payload: {}", e));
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

/// A pane type that can be created in a project.
pub struct Pane {
    pub name: String,
    pub collection: Option<String>,
    pub commands: Vec<Command>,
    pub(crate) on_create: Option<OnCreate>,
    pub(crate) on_destroy: Option<OnDestroy>,
    pub(crate) on_resize: Option<OnResize>,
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
            on_resize: None,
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

    /// Add a read-only query command to this pane.
    pub fn query<F, Fut>(mut self, name: &str, f: F) -> Self
    where
        F: Fn(&CommandRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        self.commands.push(Command::query(name, f));
        self
    }

    /// Add a mutating command to this pane.
    pub fn mutation<F, Fut>(mut self, name: &str, f: F) -> Self
    where
        F: Fn(&CommandRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        self.commands.push(Command::mutation(name, f));
        self
    }

    pub fn on_create<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &str, &serde_json::Value, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        self.on_create = Some(Arc::new(move |pane_id, cwd, extra, ctx| Box::pin(f(pane_id, cwd, extra, ctx))));
        self
    }

    pub fn on_destroy<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &str, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        self.on_destroy = Some(Arc::new(move |pane_id, reason, ctx| Box::pin(f(pane_id, reason, ctx))));
        self
    }

    pub fn on_resize<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, u16, u16, u16, u16, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        self.on_resize = Some(Arc::new(move |pane_id, cols, rows, width_px, height_px, ctx| {
            Box::pin(f(pane_id, cols, rows, width_px, height_px, ctx))
        }));
        self
    }

    pub fn subscribe_output<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(i32, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<mpsc::Receiver<OutputEvent>, String>> + Send + 'static,
    {
        self.subscribe_output = Some(Arc::new(move |pane_id, ctx| Box::pin(f(pane_id, ctx))));
        self
    }
}

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

/// An action item that appears in the addon's status bar or tab bar.
/// Can be a simple status indicator or a command button with a handler.
pub struct Action {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub description: String,
    pub(crate) handler: Option<CommandHandler>,
}

impl Action {
    pub fn new(id: &str) -> Self {
        Self {
            id: id.to_string(),
            title: String::new(),
            icon: String::new(),
            description: String::new(),
            handler: None,
        }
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

    pub fn on_execute<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&CommandRequest, &AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        self.handler = Some(Arc::new(move |req, ctx| Box::pin(f(req, ctx))));
        self
    }
}

// ---------------------------------------------------------------------------
// Keybinding — a declarative shortcut that runs an addon command
// ---------------------------------------------------------------------------

/// A user-rebindable shortcut. The `keys` spec uses the same grammar as the
/// frontend (`"cmd+shift+p"`, `"g t"`); triggering it runs the named command
/// through the addon's command handler.
pub struct Keybinding {
    pub id: String,
    pub keys: String,
    pub command: String,
    pub pane: String,
    pub description: String,
    pub scope: String,
    pub group: String,
}

impl Keybinding {
    pub fn new(id: &str, keys: &str, command: &str) -> Self {
        Self {
            id: id.to_string(),
            keys: keys.to_string(),
            command: command.to_string(),
            pane: String::new(),
            description: String::new(),
            scope: "workspace".to_string(),
            group: String::new(),
        }
    }

    pub fn pane(mut self, pane: &str) -> Self {
        self.pane = pane.to_string();
        self
    }

    pub fn description(mut self, desc: &str) -> Self {
        self.description = desc.to_string();
        self
    }

    pub fn scope(mut self, scope: &str) -> Self {
        self.scope = scope.to_string();
        self
    }

    pub fn group(mut self, group: &str) -> Self {
        self.group = group.to_string();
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
            choices: Vec::new(),
        }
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
    pub min_zem_version: String,
    pub platforms: Vec<String>,
    pub panes: Vec<Pane>,
    pub(crate) global_commands: Vec<Command>,
    pub app_events: Vec<Event>,
    pub actions: Vec<Action>,
    pub config_fields: Vec<ConfigField>,
    pub keybindings: Vec<Keybinding>,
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
            min_zem_version: "0.1.0".to_string(),
            platforms: vec!["macos".into(), "linux".into()],
            panes: Vec::new(),
            global_commands: Vec::new(),
            app_events: Vec::new(),
            actions: Vec::new(),
            config_fields: Vec::new(),
            keybindings: Vec::new(),
            on_startup: None,
        }
    }

    pub fn id(mut self, id: &str) -> Self { self.id = id.to_string(); self }
    pub fn name(mut self, name: &str) -> Self { self.name = name.to_string(); self }
    pub fn version(mut self, v: &str) -> Self { self.version = v.to_string(); self }
    pub fn description(mut self, d: &str) -> Self { self.description = d.to_string(); self }
    pub fn author(mut self, a: &str) -> Self { self.author = a.to_string(); self }
    pub fn min_zem_version(mut self, v: &str) -> Self { self.min_zem_version = v.to_string(); self }
    pub fn platform(mut self, p: &str) -> Self { self.platforms.push(p.to_string()); self }
    pub fn pane(mut self, pane: Pane) -> Self { self.panes.push(pane); self }
    pub fn command(mut self, cmd: Command) -> Self { self.global_commands.push(cmd); self }
    pub fn event(mut self, event: Event) -> Self { self.app_events.push(event); self }
    pub fn action(mut self, action: Action) -> Self { self.actions.push(action); self }
    pub fn config(mut self, field: ConfigField) -> Self { self.config_fields.push(field); self }
    pub fn keybinding(mut self, keybinding: Keybinding) -> Self { self.keybindings.push(keybinding); self }

    /// Register a startup handler that runs once when the addon initializes.
    pub fn on_startup<F, Fut>(mut self, f: F) -> Self
    where
        F: Fn(&AddonContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        self.on_startup = Some(Arc::new(move |_payload, ctx| Box::pin(f(ctx))));
        self
    }
}
