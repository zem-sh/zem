pub mod addon_types;
pub mod client;
pub mod types;
pub mod workspace_addon_types;

/// Generated protobuf types, aliased to avoid conflicts with our domain types.
pub mod proto {
    tonic::include_proto!("maal");
}

// Re-export domain types and client at crate root
pub use client::GrpcClient;
pub use types::*;
