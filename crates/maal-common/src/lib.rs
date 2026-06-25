pub mod client;
pub mod pane_addon;
pub mod types;

/// Generated protobuf types, aliased to avoid conflicts with our domain types.
pub mod proto {
    tonic::include_proto!("maal");
}

pub mod proto_addon_lifecycle {
    tonic::include_proto!("addon");
}

pub mod proto_addon_db {
    tonic::include_proto!("app");
}

// Re-export domain types and client at crate root
pub use client::GrpcClient;
pub use pane_addon::{CommandDef, CommandResult, PaneOutputEvent};
pub use types::*;
