use anyhow::Result;
use std::fs;

use crate::constant::defaults::DEFAULT_PORT;

use super::{get_data_dir, get_pid_file, is_process_running, read_pid_file, read_server_info};

pub(crate) fn handle_status() -> Result<()> {
    let data_dir = get_data_dir(None);
    let pid_file = get_pid_file(&data_dir);
    if !pid_file.exists() {
        println!("Server is not running");
        return Ok(());
    }

    let pid = read_pid_file(&data_dir)?;
    if is_process_running(pid) {
        let server_info = read_server_info(&data_dir).ok();
        let host = server_info
            .as_ref()
            .and_then(|i| i.get("host"))
            .and_then(|h| h.as_str())
            .unwrap_or("127.0.0.1");
        let port = server_info
            .as_ref()
            .and_then(|i| i.get("port"))
            .and_then(|p| p.as_u64())
            .map(|p| p as u16)
            .unwrap_or(DEFAULT_PORT);
        println!(
            "Server is running (PID: {}, Address: {}:{}, Dir: {})",
            pid,
            host,
            port,
            data_dir.display()
        );
    } else {
        println!("Server is not running (stale PID file)");
        let _ = fs::remove_file(&pid_file);
    }
    Ok(())
}
