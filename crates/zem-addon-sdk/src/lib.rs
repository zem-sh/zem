//! Build addons for the [zem](https://github.com/zem-sh/zem) terminal host.
//!
//! An addon is a normal executable that the host spawns and talks to over a Unix
//! socket. Build the whole addon with [`Addon`], hand it to [`init`], and the SDK
//! takes care of the protocol, the listener, host log forwarding, and shutting
//! down with the host:
//!
//! ```no_run
//! use serde_json::json;
//! use zem_addon_sdk::{init, Status, StatusExecuteResponse, Addon, Pane};
//!
//! #[tokio::main]
//! async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
//!     let addon = Addon::new()
//!         .id("com.example.hello")
//!         .name("hello")
//!         .version("1.0.0")
//!         .pane(Pane::new("hello").query("context", |req, _ctx| {
//!             let cwd = req.cwd.to_string();
//!             async move { Ok(json!({ "cwd": cwd })) }
//!         }))
//!         .status(
//!             Status::new("hello_open")
//!                 .read_only()
//!                 .title("Open hello pane")
//!                 .on_execute(|_req, _ctx| async move {
//!                     Ok(StatusExecuteResponse::open_pane("hello"))
//!                 }),
//!         );
//!
//!     init(addon).await
//! }
//! ```
//!
//! Handlers receive an [`AddonContext`] for host services (settings, storage,
//! notifications, pane control). See the crate README for the full builder and
//! service reference.

mod builders;
mod context;
mod host_log;
mod init;
mod manifest;
mod parent_watch;
mod serve;
mod server;

// Public API
pub use builders::{
    Addon, BackendOperation, BackendRequest, Status, StatusExecuteResponse, StatusRequest,
    ConfigField, ConfigFieldChoice, Event, Layout, OperationKind, OperationParam,
    OperationParamChoice, OperationParamType, OperationRequest, OperationScope, Pane, PaneBehavior,
    PaneOperation, PaneVariant,
};
pub use context::{AddonContext, CreatedSession, CreatedTab, ZemHostInfo};
pub use init::init;
pub use manifest::generate_manifest as manifest_generator;
pub use serve::{ServeBody, ServeOrigins, ServeRequest, ServeResponse};
pub use zem_addon_protocol::{
    AddonError, CallerContext, CallerRole, ExecutionContext, OutputEvent,
};
