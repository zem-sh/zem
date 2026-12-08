//! Start, stop and restart the locally installed Zem server.
//!
//! The host decides everything. A caller may only say *start*, *stop* or
//! *restart* — never supply a path, a PID, an argument list or a `--force`.
//! The binary comes from [`crate::detect::resolve_binary`], and the only
//! process ever signalled is the one recorded in `<data_dir>/server.pid`.
//!
//! Unix only: the server itself does not build on Windows, so there is nothing
//! to control there.

use std::path::Path;

#[cfg(unix)]
use std::process::{Command, Stdio};
#[cfg(unix)]
use std::time::Duration;

use crate::detect::{self, DetectOptions, LocalServer};

#[cfg(unix)]
const PID_FILE: &str = "server.pid";
/// How long a stop waits for a graceful shutdown before forcing it.
#[cfg(unix)]
const STOP_TIMEOUT: Duration = Duration::from_secs(5);

/// Launch the installed server and report what detection sees afterwards.
pub fn start(options: &DetectOptions) -> Result<LocalServer, String> {
    #[cfg(not(unix))]
    {
        let _ = options;
        Err("local server control is not supported on this platform".to_string())
    }
    #[cfg(unix)]
    {
        let binary = detect::resolve_binary(options)
            .ok_or("no zem binary is installed on this machine")?;
        let status = Command::new(binary)
            .args(["server", "start", "--dir"])
            .arg(&options.data_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|error| format!("failed to launch the zem binary: {error}"))?;
        if !status.success() {
            // "Already running" is the common failure; detection below the
            // handler's caller would say so. Keep the CLI's own verdict.
            return Err(format!("`zem server start` failed (exit {status})"));
        }
        Ok(detect::detect(options))
    }
}

/// Stop the running server — only ever the PID in `<data_dir>/server.pid`.
pub fn stop(options: &DetectOptions) -> Result<LocalServer, String> {
    #[cfg(not(unix))]
    {
        let _ = options;
        Err("local server control is not supported on this platform".to_string())
    }
    #[cfg(unix)]
    {
        let Some(pid) = read_pid(&options.data_dir) else {
            return Err("no server is running on this machine".to_string());
        };
        signal(pid, libc::SIGTERM);
        let deadline = std::time::Instant::now() + STOP_TIMEOUT;
        while std::time::Instant::now() < deadline {
            if !is_process_running(pid) {
                return Ok(detect::detect(options));
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        signal(pid, libc::SIGKILL);
        std::thread::sleep(Duration::from_millis(200));
        Ok(detect::detect(options))
    }
}

/// Stop, then start.
pub fn restart(options: &DetectOptions) -> Result<LocalServer, String> {
    stop(options)?;
    start(options)
}

/// The PID of the server this host may control, when one is running.
///
/// Cheaper than [`detect::detect`], which probes over HTTP: this reads the PID
/// file the server writes and checks the process, so a caller that polls — a
/// tray refreshing its menu every couple of seconds — never blocks on a
/// request that may time out.
pub fn running_pid(options: &DetectOptions) -> Option<u32> {
    #[cfg(not(unix))]
    {
        let _ = options;
        None
    }
    #[cfg(unix)]
    {
        let pid = read_pid(&options.data_dir)?;
        is_process_running(pid).then_some(pid)
    }
}

#[cfg(unix)]
fn read_pid(data_dir: &Path) -> Option<u32> {
    std::fs::read_to_string(data_dir.join(PID_FILE))
        .ok()
        .and_then(|value| value.trim().parse().ok())
}

#[cfg(unix)]
fn is_process_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

#[cfg(unix)]
fn signal(pid: u32, sig: i32) {
    unsafe {
        libc::kill(pid as i32, sig);
    }
}
