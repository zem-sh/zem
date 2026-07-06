#![allow(refining_impl_trait, refining_impl_trait_reachable, refining_impl_trait_internal)]

pub mod client;
pub mod commands;
pub mod db;
pub mod rpc;
pub mod pane_addon;
pub mod preset;
pub mod resolver;
pub mod shell_integration;
pub mod table;
pub mod task_runner;
pub mod types;
pub mod constant;
pub mod util;
pub mod addon_manager;

connectrpc::include_generated!();

// Re-export types
pub use client::GrpcClient;
pub use pane_addon::{CommandResult, PaneOutputEvent};
pub use types::*;
pub use buffa::MessageField;
pub use buffa;
