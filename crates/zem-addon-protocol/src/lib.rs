//! Shared JSON-over-Unix-socket protocol for zem addons.
//!
//! Defines the wire types, framing, and a request/response client used by the
//! zem host, the addon SDK, and addon processes so the protocol is implemented
//! exactly once.

pub mod client;
pub mod framing;
pub mod message;

pub use client::JsonClient;
pub use framing::{read_message, write_message};
pub use message::{JsonMessage, OutputEvent};
