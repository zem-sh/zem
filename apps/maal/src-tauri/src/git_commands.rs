use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
pub struct GitFileStatus {
    pub path: String,
    pub status: String,
    pub staged: bool,
}

#[derive(Serialize)]
pub struct GitStatus {
    pub branch: String,
    pub files: Vec<GitFileStatus>,
}

fn run_git(args: &[&str], cwd: &str) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .map_err(|e| format!("Failed to run git: {}", e))?;

    if output.status.success() {
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        Ok(stdout.trim().to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        Err(stderr.trim().to_string())
    }
}

#[tauri::command]
pub fn git_branch(path: String) -> Result<String, String> {
    match run_git(&["rev-parse", "--abbrev-ref", "HEAD"], &path) {
        Ok(branch) => Ok(branch),
        Err(_) => Ok("detached".to_string()),
    }
}

#[tauri::command]
pub fn git_status(path: String) -> Result<GitStatus, String> {
    let branch = git_branch(path.clone()).unwrap_or_else(|_| "unknown".to_string());

    let output = run_git(&["status", "--porcelain"], &path)?;

    let files: Vec<GitFileStatus> = output
        .lines()
        .filter(|line| !line.is_empty())
        .map(|line| {
            let (status_part, file_path) = line.split_at(2);
            let file_path = file_path.trim().to_string();
            let status = status_part.trim().to_string();
            let staged = status_part.chars().next().unwrap_or(' ') != ' ';
            GitFileStatus {
                path: file_path,
                status,
                staged,
            }
        })
        .collect();

    Ok(GitStatus { branch, files })
}

#[tauri::command]
pub fn git_root(path: String) -> Result<String, String> {
    run_git(&["rev-parse", "--show-toplevel"], &path)
}

#[tauri::command]
pub fn git_init(path: String) -> Result<String, String> {
    run_git(&["init"], &path)
}

#[tauri::command]
pub fn git_commit(path: String, message: String) -> Result<String, String> {
    run_git(&["add", "-A"], &path)?;
    run_git(&["commit", "-m", &message], &path)
}
