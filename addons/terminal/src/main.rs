mod config;
mod osc;
mod pane;
mod pty;
mod scrollback;
mod session;

use zem_addon_sdk::{init, Addon, AddonContext, Event};

use session::SessionManager;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let ctx = AddonContext::from_env();
    let mgr = SessionManager::new(ctx);
    mgr.load_settings().await;

    let addon = Addon::new()
        .id("com.zem.terminal")
        .name("terminal")
        .version("1.0.0")
        .description("Terminal pane with PTY support")
        .author("zem")
        .config(config::max_scrollback_size())
        .config(config::autosave_interval())
        .pane(pane::terminal_pane(mgr.clone()))
        .event(Event::on::<serde_json::Value, _, _>("server_stopped", {
            let mgr = mgr.clone();
            move |_payload, _ctx| {
                let mgr = mgr.clone();
                async move {
                    mgr.save_all_scrollback().await;
                    Ok(())
                }
            }
        }));

    init(addon).await
}
