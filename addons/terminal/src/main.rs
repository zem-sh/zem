mod agent;
mod config;
mod osc;
mod pane;
mod pty;
mod scrollback;
mod session;

use zem_addon_sdk::{init, Action, Addon, AddonContext, Event};

use session::SessionManager;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let ctx = AddonContext::from_env();
    let mgr = SessionManager::new(ctx);
    // Load settings in the background: `get_settings` talks to the host's
    // AddonDb socket, which may not be up yet when this addon spawns (the
    // server spawns addons before that socket starts listening). Blocking on
    // it here would trip the server's 5s addon-socket timeout — this is the
    // only addon that reads settings at startup. Settings are re-applied
    // live via the `settings_changed` event either way.
    let mgr_settings = mgr.clone();
    tokio::spawn(async move {
        mgr_settings.load_settings().await;
    });

    let addon = build_addon(mgr);
    init(addon).await
}

/// The terminal addon's manifest definition. Extracted from `main` so the
/// generated manifest can be produced from a test without launching the addon
/// (the standalone `--generate-manifest` path contacts the host during setup).
fn build_addon(mgr: SessionManager) -> Addon {
    Addon::new()
        .id("com.zem.terminal")
        .name("terminal")
        .version("1.0.0")
        .description("Terminal pane with PTY support")
        .author("zem")
        .config(config::max_scrollback_size())
        .config(config::autosave_interval())
        // Pane title + completion-notification settings (compact section next
        // to the scrollback/autosave fields).
        .config(config::temp_cwd())
        .config(config::notify_duration())
        .config(config::notify_success())
        // Coding-agent detection settings: master switch first, then per-agent
        // toggles + custom status markers. All applied live when the host
        // broadcasts `settings_changed`.
        .config(config::agents_enabled())
        .configs(config::agent_fields())
        // The Agents collection is *not* the terminal pane's default: panes
        // join it dynamically while the agent detector finds a coding agent
        // running in the PTY (via the host's `extra.agent` collection rule).
        // The manifest source id is `agent`; the host registers it under the
        // namespaced full id `com.zem.terminal:agent`.
        .collection("agent", "Agents")
        // Status-bar action listing every pane currently running a coding
        // agent. The addon publishes a live view (agent name · status, colored
        // by state, clickable to focus the pane); with no agents the view is
        // empty and the action hides itself.
        .action(
            Action::new("agents")
                .title("Agents")
                .icon("nerd:robot")
                .description("Running coding agents — click to jump to the pane")
                .read_only()
                .location("statusbar-left"),
        )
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
        }))
        .event(Event::on::<serde_json::Value, _, _>("settings_changed", {
            let mgr = mgr.clone();
            move |payload, _ctx| {
                let mgr = mgr.clone();
                async move {
                    mgr.handle_settings_changed(&payload).await;
                    Ok(())
                }
            }
        }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use zem_addon_sdk::manifest_generator;

    #[tokio::test]
    async fn manifest_contains_terminal_declaration() {
        // Standalone `--generate-manifest` can't run inside a restricted
        // sandbox (the addon contacts the host during startup), so the
        // manifest is generated here instead. Also validates the key sections.
        let mgr = SessionManager::new(AddonContext::from_env());
        let toml = manifest_generator(&build_addon(mgr));

        assert!(toml.contains("id               = \"com.zem.terminal\""));
        assert!(toml.contains("[[config]]\nname = \"agents.enabled\""));
        assert!(toml.contains("[[config]]\nname = \"agents.claude.enabled\""));
        assert!(toml.contains("[[config]]\nname = \"temp_cwd\""));
        assert!(toml.contains("[[config]]\nname = \"notify_duration_seconds\""));
        assert!(toml.contains("[[config]]\nname = \"notify_success\""));
        assert!(toml.contains("[[collection]]\nid = \"agent\""));
        assert!(toml.contains("[[action]]\nid = \"agents\""));
        assert!(toml.contains("[[pane]]\nname = \"terminal\""));

        std::fs::write("/tmp/terminal-manifest.toml", &toml)
            .expect("write manifest for deployment");
    }
}
