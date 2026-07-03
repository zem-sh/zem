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
        let port = read_server_info(&data_dir)
            .ok()
            .and_then(|info| info.get("port").and_then(|p| p.as_u64()).map(|p| p as u16))
            .unwrap_or(DEFAULT_PORT);
        println!("Server is running (PID: {}, Port: {}, Dir: {})", pid, port, data_dir.display());
    } else {
        println!("Server is not running (stale PID file)");
        let _ = fs::remove_file(&pid_file);
    }
    Ok(())
}
