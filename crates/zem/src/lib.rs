#![allow(refining_impl_trait, refining_impl_trait_reachable, refining_impl_trait_internal)]

pub mod client;
pub mod commands;
pub mod db;
pub mod grpc;
pub mod pane_addon;
pub mod resolver;
pub mod shell_integration;
pub mod table;
pub mod types;
pub mod constant;
pub mod util;
pub mod addon_manager;

/// Tonic generated code for all services
pub mod proto {
    tonic::include_proto!("zem");

    pub mod admin {
        tonic::include_proto!("zem.admin");
    }
}

pub mod proto_addon_lifecycle {
    tonic::include_proto!("addon");
}

pub mod proto_addon_db {
    tonic::include_proto!("app");
}

// Re-export types
pub use client::GrpcClient;
pub use pane_addon::{CommandResult, PaneOutputEvent};
pub use types::*;
pub use buffa::MessageField;
