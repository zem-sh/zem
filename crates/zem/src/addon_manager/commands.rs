use std::collections::HashMap;

use anyhow::Result;
use base64::Engine;

use super::{AddonManager, AddonInfo, CommandInfo, CommandOption, CommandOptionChoice, EventInfo, ActionInfo, StatusElement, RuntimeAction, ConfigFieldInfo, ConfigFieldChoiceInfo};

pub struct AddonMeta {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
}

impl AddonManager {
    pub async fn fire_app_event(&self, event_type: &str, payload: &serde_json::Value) {
        let futures: Vec<_> = self.addons.values().map(|entry| {
            let client = entry.client.clone();
            let event_type = event_type.to_string();
            let payload = payload.clone();
            async move {
                let _ = client
                    .send_request("on_app_event", serde_json::json!({
                        "event_type": event_type,
                        "payload": payload,
                    }))
                    .await;
            }
        }).collect();
        futures_util::future::join_all(futures).await;
    }

    /// Returns whether a command is declared read-only in the addon manifest.
    /// Commands not found default to `false` (treat as mutating).
    pub async fn is_command_read_only(&self, addon_id: &str, pane: Option<&str>, command: &str) -> bool {
        let entry = if addon_id.is_empty() {
            self.entry_for_pane(pane.unwrap_or("")).ok()
        } else {
            self.entry_for_id(addon_id).ok()
        };
        let Some(entry) = entry else { return false };
        entry.manifest.pane.iter().any(|p| {
            p.command.iter().any(|c| c.name == command && c.read_only)
        })
    }

    pub async fn execute_addon_command(
        &self,
        addon_id: &str,
        command: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value> {
        let entry = if addon_id.is_empty() {
            let pane_name = pane.unwrap_or("");
            self.entry_for_pane(pane_name)?
        } else {
            self.entry_for_id(addon_id)?
        };
        let client = &entry.client;
        let resp = client
            .send_request("execute_command", serde_json::json!({
                "pane_id": pane_id.unwrap_or(0),
                "pane": pane.unwrap_or(""),
                "command": command,
                "cwd": cwd.unwrap_or(""),
                "payload": base64::engine::general_purpose::STANDARD.encode(payload),
            }))
            .await
            .map_err(|e| anyhow::anyhow!("execute_addon_command failed: {}", e))?;
        Ok(resp)
    }

    pub async fn update_action(&self, addon_id: &str, action_id: &str, view: Vec<StatusElement>, options_json: &str, action: Option<&serde_json::Value>) -> Result<()> {
        let entry = self.addons.values().find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)
            .ok_or_else(|| anyhow::anyhow!("addon '{}' not found", addon_id))?;

        if !entry.manifest.action.iter().any(|a| a.id == action_id) {
            anyhow::bail!("action '{}' not found in addon '{}'", action_id, addon_id);
        }

        let mut actions = self.runtime_actions.lock().await;
        actions.insert(
            (entry.manifest.id.clone(), action_id.to_string()),
            RuntimeAction {
                view,
                options_json: options_json.to_string(),
                badge: None,
                action: action.cloned(),
            },
        );
        Ok(())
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

    pub async fn get_addon_actions(&self, addon_id: &str) -> Vec<ActionInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let entry = match self.addons.values().find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id) {
            Some(e) => e,
            None => return Vec::new(),
        };
        entry.manifest.action.iter().map(|a| {
            let key = (entry.manifest.id.clone(), a.id.clone());
            let runtime_action = runtime_actions.get(&key);
            ActionInfo {
                id: a.id.clone(),
                title: a.title.clone(),
                icon: a.icon.clone(),
                description: a.description.clone(),
                action: a.action.clone(),
                view: runtime_action.map(|v| v.view.iter().map(|e| StatusElement {
                    element_type: e.element_type.clone(),
                    value: e.value.clone(),
                    color: e.color.clone(),
                }).collect()).unwrap_or_default(),
                options_json: runtime_action.map(|v| v.options_json.clone()).unwrap_or_default(),
                badge: runtime_action.and_then(|v| v.badge.as_ref()).map(|b| super::StatusBadge {
                    value: b.value.clone(),
                    color: b.color.clone(),
                }),
                ui_action: runtime_action.and_then(|v| v.action.clone()),
            }
        }).collect()
    }

    pub async fn get_addon_action(&self, addon_id: &str, action_id: &str) -> Option<ActionInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let entry = self.addons.values().find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)?;
        let a = entry.manifest.action.iter().find(|a| a.id == action_id)?;
        let key = (entry.manifest.id.clone(), a.id.clone());
        let runtime_action = runtime_actions.get(&key);
        Some(ActionInfo {
            id: a.id.clone(),
            title: a.title.clone(),
            icon: a.icon.clone(),
            description: a.description.clone(),
            action: a.action.clone(),
            view: runtime_action.map(|v| v.view.iter().map(|e| StatusElement {
                element_type: e.element_type.clone(),
                value: e.value.clone(),
                color: e.color.clone(),
            }).collect()).unwrap_or_default(),
            options_json: runtime_action.map(|v| v.options_json.clone()).unwrap_or_default(),
            badge: runtime_action.and_then(|v| v.badge.as_ref()).map(|b| super::StatusBadge {
                value: b.value.clone(),
                color: b.color.clone(),
            }),
            ui_action: runtime_action.and_then(|v| v.action.clone()),
        })
    }

    pub async fn get_all_actions(&self) -> HashMap<String, Vec<ActionInfo>> {
        let runtime_actions = self.runtime_actions.lock().await;
        let mut result = HashMap::new();
        for entry in self.addons.values() {
            let actions: Vec<ActionInfo> = entry.manifest.action.iter().map(|a| {
                let key = (entry.manifest.id.clone(), a.id.clone());
                let runtime_action = runtime_actions.get(&key);
                    ActionInfo {
                        id: a.id.clone(),
                        title: a.title.clone(),
                        icon: a.icon.clone(),
                        description: a.description.clone(),
                        action: a.action.clone(),
                        view: runtime_action.map(|v| v.view.iter().map(|e| StatusElement {
                        element_type: e.element_type.clone(),
                        value: e.value.clone(),
                        color: e.color.clone(),
                    }).collect()).unwrap_or_default(),
                    options_json: runtime_action.map(|v| v.options_json.clone()).unwrap_or_default(),
                    badge: runtime_action.and_then(|v| v.badge.as_ref()).map(|b| super::StatusBadge {
                        value: b.value.clone(),
                        color: b.color.clone(),
                    }),
                    ui_action: runtime_action.and_then(|v| v.action.clone()),
                }
            }).collect();
            result.insert(entry.manifest.id.clone(), actions);
        }
        result
    }

    pub async fn get_addon_manifest(&self, addon_id: &str) -> Option<AddonInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let entry = self.addons.values().find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)?;
        let mut commands: Vec<CommandInfo> = Vec::new();
        let mut collections: Vec<(String, String)> = entry.manifest.collection.iter().map(|c| (c.id.clone(), c.name.clone())).collect();
        for pane in &entry.manifest.pane {
            for cmd in &pane.command {
                let options = cmd.option.iter().map(|o| CommandOption {
                    name: o.name.clone(),
                    label: o.label.clone(),
                    r#type: o.r#type.clone(),
                    default_value: o.default.clone(),
                    choices: o.choice.iter().map(|ch| CommandOptionChoice {
                        value: ch.value.clone(),
                        label: ch.label.clone(),
                    }).collect(),
                }).collect();
                commands.push(CommandInfo {
                    name: cmd.name.clone(),
                    read_only: cmd.read_only,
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
        Some(AddonInfo {
            id: entry.manifest.id.clone(),
            name: entry.manifest.name.clone(),
            version: entry.manifest.version.clone(),
            description: entry.manifest.description.clone(),
            author: entry.manifest.author.clone(),
            commands,
            collections,
            panes: entry.manifest.pane.iter().map(|p| p.name.clone()).collect(),
            events: entry.manifest.event.iter().map(|e| EventInfo {
                event_type: e.event_type.clone(),
            }).collect(),
            actions: entry.manifest.action.iter().map(|a| {
                let key = (entry.manifest.id.clone(), a.id.clone());
                let runtime_action = runtime_actions.get(&key);
                ActionInfo {
                    id: a.id.clone(),
                    title: a.title.clone(),
                    icon: a.icon.clone(),
                    description: a.description.clone(),
                    action: a.action.clone(),
                    view: runtime_action.map(|v| v.view.iter().map(|e| StatusElement {
                        element_type: e.element_type.clone(),
                        value: e.value.clone(),
                        color: e.color.clone(),
                    }).collect()).unwrap_or_default(),
                    options_json: runtime_action.map(|v| v.options_json.clone()).unwrap_or_default(),
                    badge: runtime_action.and_then(|v| v.badge.as_ref()).map(|b| super::StatusBadge {
                        value: b.value.clone(),
                        color: b.color.clone(),
                    }),
                    ui_action: runtime_action.and_then(|v| v.action.clone()),
                }
            }).collect(),
            config: entry.manifest.config.iter().map(|f| ConfigFieldInfo {
                name: f.name.clone(),
                label: f.label.clone(),
                field_type: f.r#type.clone(),
                default_value: f.default.clone(),
                description: f.description.clone(),
                choices: f.choice.iter().map(|ch| ConfigFieldChoiceInfo {
                    value: ch.value.clone(),
                    label: ch.label.clone(),
                }).collect(),
            }).collect(),
        })
    }

    pub async fn list_addons(&self) -> Vec<AddonInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        self.addons
            .values()
            .map(|entry| {
                let mut commands: Vec<CommandInfo> = Vec::new();
                let mut collections: Vec<(String, String)> = entry.manifest.collection.iter().map(|c| (c.id.clone(), c.name.clone())).collect();
                for pane in &entry.manifest.pane {
                    for cmd in &pane.command {
                        let options = cmd.option.iter().map(|o| CommandOption {
                            name: o.name.clone(),
                            label: o.label.clone(),
                            r#type: o.r#type.clone(),
                            default_value: o.default.clone(),
                            choices: o.choice.iter().map(|ch| CommandOptionChoice {
                                value: ch.value.clone(),
                                label: ch.label.clone(),
                            }).collect(),
                        }).collect();
                        commands.push(CommandInfo {
                            name: cmd.name.clone(),
                            read_only: cmd.read_only,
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
                AddonInfo {
                    id: entry.manifest.id.clone(),
                    name: entry.manifest.name.clone(),
                    version: entry.manifest.version.clone(),
                    description: entry.manifest.description.clone(),
                    author: entry.manifest.author.clone(),
                    commands,
                    collections,
                    panes: entry.manifest.pane.iter().map(|p| p.name.clone()).collect(),
                    events: entry.manifest.event.iter().map(|e| EventInfo {
                        event_type: e.event_type.clone(),
                    }).collect(),
                    actions: entry.manifest.action.iter().map(|a| {
                        let key = (entry.manifest.id.clone(), a.id.clone());
                        let runtime_action = runtime_actions.get(&key);
                ActionInfo {
                    id: a.id.clone(),
                    title: a.title.clone(),
                    icon: a.icon.clone(),
                    description: a.description.clone(),
                    action: a.action.clone(),
                    view: runtime_action.map(|v| v.view.iter().map(|e| StatusElement {
                                element_type: e.element_type.clone(),
                                value: e.value.clone(),
                                color: e.color.clone(),
                            }).collect()).unwrap_or_default(),
                            options_json: runtime_action.map(|v| v.options_json.clone()).unwrap_or_default(),
                            badge: runtime_action.and_then(|v| v.badge.as_ref()).map(|b| super::StatusBadge {
                                value: b.value.clone(),
                                color: b.color.clone(),
                            }),
                            ui_action: runtime_action.and_then(|v| v.action.clone()),
                        }
                    }).collect(),
                    config: entry.manifest.config.iter().map(|f| ConfigFieldInfo {
                        name: f.name.clone(),
                        label: f.label.clone(),
                        field_type: f.r#type.clone(),
                        default_value: f.default.clone(),
                        description: f.description.clone(),
                        choices: f.choice.iter().map(|ch| ConfigFieldChoiceInfo {
                            value: ch.value.clone(),
                            label: ch.label.clone(),
                        }).collect(),
                    }).collect(),
                }
            })
            .collect()
    }
}
