//! Local host duties for the Zem clients.
//!
//! `crates/zem` is the server and knows nothing about clients. Everything a
//! client needs from the machine it runs on lives here, so one dependency
//! serves the desktop shell (over IPC) and the browser build's `zem-web`
//! binary (over HTTP) with identical behaviour:
//!
//! * [`detect`] — is there a Zem server on this machine: running, installed
//!   but stopped, or nothing local.
//! * [`ext_install`] — install and remove pane extension bundles.
//! * [`config`] — the settings file every client surface shares.
//! * [`connections`] — the server list shared with the CLI.
//! * [`lifecycle`] — start, stop and restart the installed server.
//!
//! Nothing here is tied to a transport: no HTTP types, no Tauri types, no
//! async runtime. A host surface decides how to expose these, and every path
//! is injectable so tests never touch a real home directory.
//!
//! The HTTP surface itself is behind the default `serve` feature, so an
//! embedder that only wants the library does not pull in a web server.

pub mod config;
pub mod connections;
pub mod detect;
pub mod ext_install;
pub mod lifecycle;
pub mod secrets;

#[cfg(feature = "serve")]
pub mod fonts;
#[cfg(feature = "serve")]
pub mod origin;
#[cfg(feature = "serve")]
pub mod serve;
#[cfg(feature = "serve")]
pub mod spa;
#[cfg(feature = "serve")]
pub mod tunnel_proxy;

pub use detect::{detect, DetectOptions, LocalServer, ProbeOutcome, ServerInfo, State};

use std::path::PathBuf;

/// This user's home directory, or `.` when the environment has none.
pub fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("."))
}
