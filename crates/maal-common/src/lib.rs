pub mod client;
pub mod pane_addon;
pub mod types;

/// Generated protobuf types, aliased to avoid conflicts with our domain types.
pub mod proto {
    tonic::include_proto!("maal");
}

// Re-export domain types and client at crate root
pub use client::GrpcClient;
pub use pane_addon::{PaneAddon, PaneDb, PaneHandle, PaneOutputEvent, CommandAddon, CommandDef, CommandResult};
pub use types::*;
