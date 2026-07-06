use std::path::{Path, PathBuf};

pub const PID_FILE: &str = "server.pid";
pub const LOG_FILE: &str = "server.log";
pub const SERVER_INFO_FILE: &str = "server.info";
pub const ADMIN_SOCKET: &str = "admin.sock";
pub const DATABASE_FILE: &str = "zem.db";
pub const SHELL_INTEGRATION_DIR: &str = "shell-integration";
pub const PRESETS_DIR: &str = "presets";

pub(crate) fn get_pid_file(data_dir: &Path) -> PathBuf {
    data_dir.join(PID_FILE)
}

pub(crate) fn get_log_file(data_dir: &Path) -> PathBuf {
    data_dir.join(LOG_FILE)
}

pub(crate) fn get_server_info_file(data_dir: &Path) -> PathBuf {
    data_dir.join(SERVER_INFO_FILE)
}

pub(crate) fn get_admin_socket_path(data_dir: &Path) -> PathBuf {
    data_dir.join(ADMIN_SOCKET)
}

pub fn get_presets_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(PRESETS_DIR)
}
