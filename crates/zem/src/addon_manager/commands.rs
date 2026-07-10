use anyhow::Result;
use base64::Engine;

use super::{AddonManager, AddonInfo, CommandInfo, CommandOption, CommandOptionChoice, EventInfo, StatusInfo, StatusElement, RuntimeStatus};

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

    pub async fn execute_addon_command(
        &self,
        addon_id: &str,
        command: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
    ) -> Result<serde_json::Value> {
        let entry = if addon_id.is_empty() {
            let pane_name = pane.unwrap_or("");
            self.entry_for_pane_name(pane_name)?
        } else {
            self.entry_for_id(addon_id)?
        };
        let client = &entry.client;
        let resp = client
            .send_request("execute_command", serde_json::json!({
                "pane_id": pane_id.unwrap_or(0),
                "pane": pane.unwrap_or(""),
                "command": command,
                "payload": base64::engine::general_purpose::STANDARD.encode(payload),
            }))
            .await
            .map_err(|e| anyhow::anyhow!("execute_addon_command failed: {}", e))?;
        Ok(resp)
    }

    pub async fn update_status(&self, addon_id: &str, status_id: &str, view: Vec<StatusElement>, options_json: &str) -> Result<()> {
        let entry = self.addons.values().find(|e| e.manifest.id == addon_id || e.manifest.short_key() == addon_id)
            .ok_or_else(|| anyhow::anyhow!("addon '{}' not found", addon_id))?;

        // Check if status exists in manifest
        if !entry.manifest.status.iter().any(|s| s.id == status_id) {
            anyhow::bail!("status '{}' not found in addon '{}'", status_id, addon_id);
        }

        let mut statuses = self.runtime_statuses.lock().await;
        statuses.insert(
            (addon_id.to_string(), status_id.to_string()),
            RuntimeStatus {
                view,
                options_json: options_json.to_string(),
                badge: None,
            },
        );
        Ok(())
    }

    pub async fn list_addons(&self) -> Vec<AddonInfo> {
        let runtime_statuses = self.runtime_statuses.lock().await;
        self.addons
            .values()
            .map(|entry| {
                let mut commands: Vec<CommandInfo> = entry.manifest.command.iter().map(|c| {
                    let options = c.option.iter().map(|o| CommandOption {
                        name: o.name.clone(),
                        label: o.label.clone(),
                        r#type: o.r#type.clone(),
                        default_value: o.default.clone(),
                        choices: o.choice.iter().map(|ch| CommandOptionChoice {
                            value: ch.value.clone(),
                            label: ch.label.clone(),
                        }).collect(),
                    }).collect();
                    CommandInfo {
                        name: c.name.clone(),
                        description: c.description.clone(),
                        pane: String::new(),
                        title: c.title.clone(),
                        icon: c.icon.clone(),
                        options,
                    }
                }).collect();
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
                    statuses: entry.manifest.status.iter().map(|s| {
                        let key = (entry.manifest.id.clone(), s.id.clone());
                        let runtime_status = runtime_statuses.get(&key);
                        StatusInfo {
                            id: s.id.clone(),
                            action: s.action.clone(),
                            view: runtime_status.map(|v| v.view.iter().map(|e| StatusElement {
                                element_type: e.element_type.clone(),
                                value: e.value.clone(),
                                color: e.color.clone(),
                            }).collect()).unwrap_or_default(),
                            options_json: runtime_status.map(|v| v.options_json.clone()).unwrap_or_default(),
                            badge: runtime_status.and_then(|v| v.badge.as_ref()).map(|b| super::StatusBadge {
                                value: b.value.clone(),
                                color: b.color.clone(),
                            }),
                        }
                    }).collect(),
                }
            })
            .collect()
    }
}
