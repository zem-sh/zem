use anyhow::Result;
use std::fs;

use crate::constant::defaults::{SIGKILL_DELAY_MS, STOP_MAX_ATTEMPTS, STOP_POLL_INTERVAL_MS};

use super::{get_data_dir, get_pid_file, is_process_running, read_pid_file};

pub(crate) fn handle_stop() -> Result<()> {
    let data_dir = get_data_dir(None);
    let pid_file = get_pid_file(&data_dir);
    if !pid_file.exists() {
        println!("Server is not running");
        return Ok(());
    }

    let pid = read_pid_file(&data_dir)?;
    if !is_process_running(pid) {
        println!("Server is not running (stale PID file)");
        let _ = fs::remove_file(&pid_file);
        return Ok(());
    }

    println!("Stopping server (PID: {})...", pid);
    unsafe {
        libc::kill(pid as i32, libc::SIGTERM);
    }

    let mut attempts = 0;
    while is_process_running(pid) && attempts < STOP_MAX_ATTEMPTS {
        std::thread::sleep(std::time::Duration::from_millis(STOP_POLL_INTERVAL_MS));
        attempts += 1;
    }

    if is_process_running(pid) {
        println!("Server did not stop gracefully, sending SIGKILL...");
        unsafe {
            libc::kill(pid as i32, libc::SIGKILL);
        }
        std::thread::sleep(std::time::Duration::from_millis(SIGKILL_DELAY_MS));
    }

    let _ = fs::remove_file(&pid_file);
    println!("Server stopped");
    Ok(())
}
