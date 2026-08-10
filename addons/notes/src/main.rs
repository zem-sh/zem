mod actions;
mod pane;
mod storage;

use zem_addon_sdk::{init, Addon, Event};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.notes")
        .name("notes")
        .version("1.0.0")
        .description("Minimal Markdown notes with Vim editing")
        .author("zem")
        .collection("Notes", "Notes")
        .action(actions::open_note())
        // Keep the saved-note list fresh for the workspace the user is in:
        // on focus/cwd changes and when a project's directory changes.
        .event(Event::on(
            "cwd_changed",
            |payload: serde_json::Value, ctx| {
                let ctx = ctx.clone();
                async move {
                    let workspace_id = payload
                        .get("workspace_id")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32;
                    let project_id = payload.get("project_id").and_then(|v| v.as_i64()).unwrap_or(0);
                    actions::refresh_list(&ctx, workspace_id, project_id).await;
                    Ok(())
                }
            },
        ))
        .event(Event::on(
            "project_cwd_changed",
            |payload: serde_json::Value, ctx| {
                let ctx = ctx.clone();
                async move {
                    let workspace_id = payload
                        .get("workspace_id")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0) as i32;
                    let project_id = payload.get("project_id").and_then(|v| v.as_i64()).unwrap_or(0);
                    actions::refresh_list(&ctx, workspace_id, project_id).await;
                    Ok(())
                }
            },
        ))
        .pane(pane::notes_pane());

    init(addon).await
}
