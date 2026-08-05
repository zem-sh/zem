use std::collections::HashMap;

use anyhow::Result;
use base64::Engine;

use super::manifest::AddonPane;
use super::{
    ActionInfo, AddonError, AddonInfo, AddonManager, CommandInfo, CommandOption, CommandOptionChoice,
    ConfigFieldChoiceInfo, ConfigFieldInfo, EventInfo, RuntimeAction, StatusBadge, StatusElement,
};

pub struct AddonMeta {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
}

// ── Private helpers ──────────────────────────────────────────────────────

/// Look up a runtime action scoped to `workspace_id`, falling back to the
/// global scope (workspace_id 0) when no workspace-specific state exists.
fn find_runtime_action<'a>(
    runtime_actions: &'a HashMap<(String, String, i32), RuntimeAction>,
    manifest_id: &str,
    action_id: &str,
    workspace_id: i32,
) -> Option<&'a RuntimeAction> {
    let scoped_key = (manifest_id.to_string(), action_id.to_string(), workspace_id);
    if let Some(ra) = runtime_actions.get(&scoped_key) {
        return Some(ra);
    }
    // Fall back to global (workspace_id 0)
    let global_key = (manifest_id.to_string(), action_id.to_string(), 0);
    runtime_actions.get(&global_key)
}

fn build_action_info(
    manifest_id: &str,
    a: &super::manifest::AddonAction,
    runtime_actions: &HashMap<(String, String, i32), RuntimeAction>,
    workspace_id: i32,
) -> ActionInfo {
    let ra = find_runtime_action(runtime_actions, manifest_id, &a.id, workspace_id);
    ActionInfo {
        id: a.id.clone(),
        title: a.title.clone(),
        icon: a.icon.clone(),
        description: a.description.clone(),
        kind: a.kind,
        action: a.action.clone(),
        location: a.location.clone(),
        view: ra
            .map(|v| {
                v.view
                    .iter()
                    .map(|e| StatusElement {
                        element_type: e.element_type.clone(),
                        value: e.value.clone(),
                        color: e.color.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        options_json: ra.map(|v| v.options_json.clone()).unwrap_or_default(),
        badge: ra.and_then(|v| v.badge.as_ref()).map(|b| StatusBadge {
            value: b.value.clone(),
            color: b.color.clone(),
        }),
        ui_action: ra.and_then(|v| v.action.clone()),
    }
}

fn build_commands_from_panes(
    panes: &[AddonPane],
    collections: &mut Vec<(String, String)>,
) -> Vec<CommandInfo> {
    let mut commands = Vec::new();
    for pane in panes {
        for cmd in &pane.command {
            let options = cmd
                .option
                .iter()
                .map(|o| CommandOption {
                    name: o.name.clone(),
                    label: o.label.clone(),
                    r#type: o.r#type.clone(),
                    default_value: o.default.clone(),
                    choices: o
                        .choice
                        .iter()
                        .map(|ch| CommandOptionChoice {
                            value: ch.value.clone(),
                            label: ch.label.clone(),
                        })
                        .collect(),
                })
                .collect();
            commands.push(CommandInfo {
                name: cmd.name.clone(),
                kind: cmd.kind,
                description: cmd.description.clone(),
                pane: pane.name.clone(),
                title: cmd.title.clone(),
                icon: cmd.icon.clone(),
                options,
            });
        }
        if let Some(ref collection) = pane.collection {
            if !collections.iter().any(|(id, _)| id == collection) {
                collections.push((collection.clone(), collection.clone()));
            }
        }
    }
    commands
}

// ── AddonManager implementation ──────────────────────────────────────────

impl AddonManager {
    pub async fn fire_app_event(&self, event_type: &str, payload: &serde_json::Value) {
        let futures: Vec<_> = self
            .addons
            .values()
            .map(|entry| {
                let client = entry.client.clone();
                let event_type = event_type.to_string();
                let payload = payload.clone();
                async move {
                    let _ = client
                        .request(
                            "on_app_event",
                            serde_json::json!({
                                "event_type": event_type,
                                "payload": payload,
                            }),
                        )
                        .await;
                }
            })
            .collect();
        futures_util::future::join_all(futures).await;
    }

    /// Execute a read-only query on an addon. The caller is responsible for
    /// enforcing read access; queries never mutate state by definition.
    pub async fn execute_addon_query(
        &self,
        addon_id: &str,
        query: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        self.dispatch_command(addon_id, query, payload, pane, pane_id, cwd)
            .await
    }

    /// Execute a mutating command on an addon. The caller is responsible for
    /// enforcing write access; mutations change state by definition.
    pub async fn execute_addon_mutation(
        &self,
        addon_id: &str,
        mutation: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        self.dispatch_command(addon_id, mutation, payload, pane, pane_id, cwd)
            .await
    }

    async fn dispatch_command(
        &self,
        addon_id: &str,
        command: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        let entry = if addon_id.is_empty() {
            let pane_name = pane.unwrap_or("");
            self.entry_for_pane(pane_name)
                .map_err(|e| AddonError::internal(e.to_string()))?
        } else {
            self.entry_for_id(addon_id)
                .map_err(|e| AddonError::internal(e.to_string()))?
        };
        let short_key = entry.manifest.short_key().to_string();
        self.client_request(
            &short_key,
            "execute_command",
            serde_json::json!({
                "pane_id": pane_id.unwrap_or(0),
                "pane": pane.unwrap_or(""),
                "command": command,
                "cwd": cwd.unwrap_or(""),
                "payload": base64::engine::general_purpose::STANDARD.encode(payload),
            }),
        )
        .await
    }

    pub async fn update_action(
        &self,
        addon_id: &str,
        action_id: &str,
        workspace_id: i32,
        view: Vec<StatusElement>,
        options_json: &str,
        action: Option<&serde_json::Value>,
    ) -> Result<()> {
        let entry = self
            .addons
            .values()
            .find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)
            .ok_or_else(|| anyhow::anyhow!("addon '{}' not found", addon_id))?;

        if !entry.manifest.action.iter().any(|a| a.id == action_id) {
            anyhow::bail!("action '{}' not found in addon '{}'", action_id, addon_id);
        }

        let mut actions = self.runtime_actions.lock().await;
        actions.insert(
            (entry.manifest.id.clone(), action_id.to_string(), workspace_id),
            RuntimeAction {
                view,
                options_json: options_json.to_string(),
                badge: None,
                action: action.cloned(),
            },
        );
        Ok(())
    }

    /// Remove all runtime action state for a workspace.
    pub async fn clear_workspace_actions(&self, workspace_id: i32) {
        let mut actions = self.runtime_actions.lock().await;
        actions.retain(|(_addon_id, _action_id, ws_id), _| *ws_id != workspace_id);
    }

    pub async fn list_addon_meta(&self) -> Vec<AddonMeta> {
        self.addons
            .values()
            .map(|entry| AddonMeta {
                id: entry.manifest.id.clone(),
                name: entry.manifest.name.clone(),
                version: entry.manifest.version.clone(),
                description: entry.manifest.description.clone(),
                author: entry.manifest.author.clone(),
            })
            .collect()
    }

    pub async fn get_addon_actions(&self, addon_id: &str, workspace_id: i32) -> Vec<ActionInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let entry = match self
            .addons
            .values()
            .find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)
        {
            Some(e) => e,
            None => return Vec::new(),
        };
        entry
            .manifest
            .action
            .iter()
            .map(|a| build_action_info(&entry.manifest.id, a, &runtime_actions, workspace_id))
            .collect()
    }

    pub async fn get_addon_action(&self, addon_id: &str, action_id: &str, workspace_id: i32) -> Option<ActionInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let entry = self
            .addons
            .values()
            .find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)?;
        let a = entry.manifest.action.iter().find(|a| a.id == action_id)?;
        Some(build_action_info(&entry.manifest.id, a, &runtime_actions, workspace_id))
    }

    pub async fn get_all_actions(&self, workspace_id: i32) -> HashMap<String, Vec<ActionInfo>> {
        let runtime_actions = self.runtime_actions.lock().await;
        let mut result = HashMap::new();
        for entry in self.addons.values() {
            let actions: Vec<ActionInfo> = entry
                .manifest
                .action
                .iter()
                .map(|a| build_action_info(&entry.manifest.id, a, &runtime_actions, workspace_id))
                .collect();
            result.insert(entry.manifest.id.clone(), actions);
        }
        result
    }

    pub async fn get_addon_manifest(&self, addon_id: &str, workspace_id: i32) -> Option<AddonInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let entry = self
            .addons
            .values()
            .find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)?;

        let mut collections: Vec<(String, String)> = entry
            .manifest
            .collection
            .iter()
            .map(|c| (c.id.clone(), c.name.clone()))
            .collect();
        let commands = build_commands_from_panes(&entry.manifest.pane, &mut collections);

        Some(AddonInfo {
            id: entry.manifest.id.clone(),
            name: entry.manifest.name.clone(),
            version: entry.manifest.version.clone(),
            description: entry.manifest.description.clone(),
            author: entry.manifest.author.clone(),
            commands,
            collections,
            panes: entry
                .manifest
                .pane
                .iter()
                .map(|p| p.name.clone())
                .collect(),
            events: entry
                .manifest
                .event
                .iter()
                .map(|e| EventInfo {
                    event_type: e.event_type.clone(),
                })
                .collect(),
            actions: entry
                .manifest
                .action
                .iter()
                .map(|a| build_action_info(&entry.manifest.id, a, &runtime_actions, workspace_id))
                .collect(),
            config: entry
                .manifest
                .config
                .iter()
                .map(|f| ConfigFieldInfo {
                    name: f.name.clone(),
                    label: f.label.clone(),
                    field_type: f.r#type.clone(),
                    default_value: f.default.clone(),
                    description: f.description.clone(),
                    choices: f
                        .choice
                        .iter()
                        .map(|ch| ConfigFieldChoiceInfo {
                            value: ch.value.clone(),
                            label: ch.label.clone(),
                        })
                        .collect(),
                })
                .collect(),
        })
    }

    pub async fn list_addons(&self, workspace_id: i32) -> Vec<AddonInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        self.addons
            .values()
            .map(|entry| {
                let mut collections: Vec<(String, String)> = entry
                    .manifest
                    .collection
                    .iter()
                    .map(|c| (c.id.clone(), c.name.clone()))
                    .collect();
                let commands = build_commands_from_panes(&entry.manifest.pane, &mut collections);
                AddonInfo {
                    id: entry.manifest.id.clone(),
                    name: entry.manifest.name.clone(),
                    version: entry.manifest.version.clone(),
                    description: entry.manifest.description.clone(),
                    author: entry.manifest.author.clone(),
                    commands,
                    collections,
                    panes: entry
                        .manifest
                        .pane
                        .iter()
                        .map(|p| p.name.clone())
                        .collect(),
                    events: entry
                        .manifest
                        .event
                        .iter()
                        .map(|e| EventInfo {
                            event_type: e.event_type.clone(),
                        })
                        .collect(),
                    actions: entry
                        .manifest
                        .action
                        .iter()
                        .map(|a| build_action_info(&entry.manifest.id, a, &runtime_actions, workspace_id))
                        .collect(),
                    config: entry
                        .manifest
                        .config
                        .iter()
                        .map(|f| ConfigFieldInfo {
                            name: f.name.clone(),
                            label: f.label.clone(),
                            field_type: f.r#type.clone(),
                            default_value: f.default.clone(),
                            description: f.description.clone(),
                            choices: f
                                .choice
                                .iter()
                                .map(|ch| ConfigFieldChoiceInfo {
                                    value: ch.value.clone(),
                                    label: ch.label.clone(),
                                })
                                .collect(),
                        })
                        .collect(),
                }
            })
            .collect()
    }
}
