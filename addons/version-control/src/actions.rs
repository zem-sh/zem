use zem_addon_sdk::Action;

use crate::wrap;

/// Branch selector — clicking opens a branch picker.
pub fn git_branch() -> Action {
    Action::new("git_branch")
        .title("Git Branch")
        .icon("nerd:code-branch")
        .description("Current git branch name")
        .on_execute(wrap!(crate::handlers::handle_checkout_branch_from_status))
}

/// Change counter — clicking opens the version-control pane.
pub fn git_changes() -> Action {
    Action::new("git_changes")
        .query()
        .title("Git Changes")
        .icon("nerd:pencil")
        .description("Number of uncommitted changes")
        .on_execute(|_, _| async {
            Ok(serde_json::json!({"open_pane": "version-control"}))
        })
}

/// Ahead/behind indicator — read-only, no handler needed.
pub fn git_remote_status() -> Action {
    Action::new("git_remote_status")
        .title("Remote Status")
        .icon("nerd:cloud-upload-alt")
        .description("Ahead/behind vs upstream branch")
}
