use crate::constant::strings::{SHELL, SHELL_ARG};

pub async fn run_command(cwd: &str, command: &str) -> (i32, String) {
    let output = tokio::process::Command::new(SHELL)
        .arg(SHELL_ARG)
        .arg(command)
        .current_dir(cwd)
        .output()
        .await;

    match output {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout).to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).to_string();
            let mut result = stdout;
            if !stderr.is_empty() {
                if !result.is_empty() {
                    result.push('\n');
                }
                result.push_str(&stderr);
            }
            (output.status.code().unwrap_or(-1), result)
        }
        Err(e) => (-1, format!("failed to run command: {e}")),
    }
}
