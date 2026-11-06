//! Zem server process control for the tray menu.
//!
//! The desktop app does not host the server itself: it drives the `zem` CLI
//! (`zem server start --dir ~/.zem`) and reads the PID/info files the server
//! writes, exactly like the CLI does.

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

pub const DEFAULT_HOST: &str = "127.0.0.1";
pub const DEFAULT_PORT: u16 = 50051;

const PID_FILE: &str = "server.pid";
const LOG_FILE: &str = "server.log";
const SERVER_INFO_FILE: &str = "server.info";

/// Shared data directory (`~/.zem`) used by the server, the CLI and the app.
pub fn data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".zem")
}

pub fn log_file() -> PathBuf {
    data_dir().join(LOG_FILE)
}

pub struct ServerStatus {
    pub pid: u32,
    pub host: String,
    pub port: u16,
}

/// Status of a running server, if the PID file points at a live process.
pub fn status() -> Option<ServerStatus> {
    let pid = read_pid()?;
    if !is_process_running(pid) {
        return None;
    }

    let info = std::fs::read_to_string(data_dir().join(SERVER_INFO_FILE))
        .ok()
        .and_then(|value| serde_json::from_str::<serde_json::Value>(&value).ok());
    let host = info
        .as_ref()
        .and_then(|value| value.get("host"))
        .and_then(|value| value.as_str())
        .unwrap_or(DEFAULT_HOST)
        .to_string();
    let port = info
        .as_ref()
        .and_then(|value| value.get("port"))
        .and_then(|value| value.as_u64())
        .map(|value| value as u16)
        .unwrap_or(DEFAULT_PORT);

    Some(ServerStatus { pid, host, port })
}

pub fn start() {
    let spawned = server_command()
        .args(["server", "start", "--dir"])
        .arg(data_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    if let Err(error) = spawned {
        eprintln!("Failed to start zem server: {error}");
    }
}

pub fn stop() {
    let Some(status) = status() else {
        return;
    };

    signal(status.pid, libc::SIGTERM);
    // Give the server a moment to shut down gracefully, then force-kill.
    for _ in 0..50 {
        if !is_process_running(status.pid) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if is_process_running(status.pid) {
        signal(status.pid, libc::SIGKILL);
        std::thread::sleep(Duration::from_millis(200));
    }
}

pub fn restart() {
    stop();
    start();
}

fn read_pid() -> Option<u32> {
    std::fs::read_to_string(data_dir().join(PID_FILE))
        .ok()
        .and_then(|value| value.trim().parse().ok())
}

fn is_process_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

fn signal(pid: u32, signal: i32) {
    unsafe {
        libc::kill(pid as i32, signal);
    }
}

/// Resolve the `zem` CLI: `ZEM_SERVER_BIN`, a sibling of the app binary, or
/// `zem` from `PATH`.
fn server_command() -> Command {
    if let Ok(path) = std::env::var("ZEM_SERVER_BIN") {
        return Command::new(path);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("zem");
            if sibling.exists() {
                return Command::new(sibling);
            }
        }
    }
    Command::new("zem")
}
