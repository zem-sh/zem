//! Shared JSON-over-Unix-socket protocol for zem addons.
//!
//! Defines the wire types, framing, and a request/response client used by the
//! zem host, the addon SDK, and addon processes so the protocol is implemented
//! exactly once.

pub mod client;
pub mod framing;
pub mod message;
pub mod serve;

/// Version of the newline-delimited JSON request/response wire format.
///
/// Two is the version that knows a pane can serve a local origin: the manifest
/// carries `serves_origin`, and an addon that uses it asks for this version, so
/// a host that predates it refuses to load that addon rather than reading a
/// manifest it does not understand.
///
/// Three adds layout engines: `[[layout]]` in the manifest and the
/// `layout_init` / `layout_apply` / `layout_place` / `layout_remove` /
/// `layout_present` methods.
///
/// Four adds pane variants: `[[pane.variant]]` in the manifest, each carrying
/// launch parameters a creation menu offers beside the pane.
///
/// Five adds pane-scoped config fields: `pane = "<pane name>"` in `[[config]]`
/// moves a setting out of the addon-level settings and into that pane's.
///
/// Six adds config field presentation metadata: `section = "..."` groups
/// settings into accordion sections and `group = "..."` nests fields into a
/// labelled card within a section.
/// Seven separates trusted caller and execution metadata from raw payloads.
/// Eight adds pane-independent backend operations and explicit pane-instance
/// requirements.
/// Nine adds binary pane-input request frames, with the legacy JSON method
/// retained for addons built against older protocol versions.
pub const ADDON_PROTOCOL_VERSION: u32 = 9;

pub use client::JsonClient;
pub use framing::{
    read_input_request, read_message, read_output_event, write_input_request, write_message,
    write_output_event, INPUT_FRAME_KIND,
};
pub use message::{
    AddonError, BinaryInputRequest, CallerContext, CallerRole, ExecutionContext,
    InputRequestMeta, JsonMessage, OutputEvent, ERR_ADDON_BASE, ERR_ADDON_PROCESS_DEAD,
    ERR_HANDLER_PANIC, ERR_INTERNAL, ERR_INVALID_PAYLOAD, ERR_NOT_SUPPORTED, ERR_OK,
    ERR_PERMISSION_DENIED, ERR_TIMEOUT, ERR_UNKNOWN_METHOD, ERR_UNKNOWN_OPERATION,
};
