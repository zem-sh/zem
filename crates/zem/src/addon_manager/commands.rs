use std::collections::HashMap;

use anyhow::{anyhow, Result};
use base64::Engine;

use super::manifest::{AddonOperation, AddonPane, OperationKind};
use super::{
    ActionInfo, AddonError, AddonInfo, AddonManager, AddonPaneInfo, ConfigFieldChoiceInfo,
    ConfigFieldInfo, EventInfo, OperationInfo, RuntimeAction, StatusBadge, StatusElement,
};

pub struct AddonMeta {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub panes: Vec<AddonPaneInfo>,
}

fn find_runtime_action<'a>(
    runtime_actions: &'a HashMap<(String, String, i32), RuntimeAction>,
    manifest_id: &str,
    action_id: &str,
    workspace_id: i32,
) -> Option<&'a RuntimeAction> {
    let scoped_key = (manifest_id.to_string(), action_id.to_string(), workspace_id);
    runtime_actions
        .get(&scoped_key)
        .or_else(|| runtime_actions.get(&(manifest_id.to_string(), action_id.to_string(), 0)))
}

fn build_action_info(
    manifest_id: &str,
    action: &super::manifest::AddonAction,
    runtime_actions: &HashMap<(String, String, i32), RuntimeAction>,
    workspace_id: i32,
) -> ActionInfo {
    let runtime = find_runtime_action(runtime_actions, manifest_id, &action.id, workspace_id);
    ActionInfo {
        id: action.id.clone(),
        title: action.title.clone(),
        icon: action.icon.clone(),
        description: action.description.clone(),
        requires_write: action.requires_write,
        location: action.location.clone(),
        view: runtime
            .map(|value| {
                value
                    .view
                    .iter()
                    .map(|element| StatusElement {
                        element_type: element.element_type.clone(),
                        value: element.value.clone(),
                        color: element.color.clone(),
                        data: element.data.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        options_json: runtime
            .map(|value| value.options_json.clone())
            .unwrap_or_default(),
        badge: runtime
            .and_then(|value| value.badge.as_ref())
            .map(|badge| StatusBadge {
                value: badge.value.clone(),
                color: badge.color.clone(),
            }),
        ui_action: runtime.and_then(|value| value.action.clone()),
        executable: action.executable || runtime.and_then(|value| value.action.as_ref()).is_some(),
    }
}

fn operation_info(operation: &AddonOperation, pane: &str, kind: OperationKind) -> OperationInfo {
    OperationInfo {
        name: operation.name.clone(),
        kind,
        description: operation.description.clone(),
        pane: pane.to_string(),
        title: operation.title.clone(),
        icon: operation.icon.clone(),
    }
}

fn build_operations_from_panes(
    addon_id: &str,
    panes: &[AddonPane],
    collections: &mut Vec<(String, String)>,
) -> Vec<OperationInfo> {
    let mut operations = Vec::new();
    for pane in panes {
        let pane_id = pane.id(addon_id);
        operations.extend(
            pane.query
                .iter()
                .map(|operation| operation_info(operation, &pane_id, OperationKind::Query)),
        );
        operations.extend(
            pane.mutation
                .iter()
                .map(|operation| operation_info(operation, &pane_id, OperationKind::Mutation)),
        );
        if let Some(collection) = &pane.collection {
            if !collections.iter().any(|(id, _)| id == collection) {
                collections.push((collection.clone(), collection.clone()));
            }
        }
    }
    operations
}

impl AddonManager {
    pub async fn fire_app_event(&self, event_type: &str, payload: &serde_json::Value) {
        // Mirror the event to the in-process tap so tests (and any embedded
        // consumer) can observe app-event payloads without a real addon
        // process. `None` in production — purely a test seam.
        if let Some(tap) = &self.app_event_tap {
            let _ = tap.send(crate::types::Event {
                event_type: event_type.to_string(),
                payload: payload.to_string(),
                timestamp: std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs() as i64,
                workspace_id: None,
            });
        }

        let clients: Vec<zem_addon_protocol::JsonClient> = {
            let state = self.state();
            state
                .addons
                .values()
                .map(|entry| entry.client.clone())
                .collect()
        };
        let futures = clients.into_iter().map(|client| {
            let event_type = event_type.to_string();
            let payload = payload.clone();
            async move {
                let _ = client
                    .request(
                        "on_app_event",
                        serde_json::json!({ "event_type": event_type, "payload": payload }),
                    )
                    .await;
            }
        });
        futures_util::future::join_all(futures).await;
    }

    pub async fn execute_addon_query(
        &self,
        addon_id: &str,
        query: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        self.dispatch_operation(addon_id, query, "query", payload, pane, pane_id, cwd)
            .await
    }

    pub async fn execute_addon_mutation(
        &self,
        addon_id: &str,
        mutation: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        self.dispatch_operation(addon_id, mutation, "mutation", payload, pane, pane_id, cwd)
            .await
    }

    pub async fn execute_addon_action(
        &self,
        addon_id: &str,
        action: &str,
        payload: &[u8],
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        let entry = self
            .entry_for_id(addon_id)
            .map_err(|error| AddonError::internal(error.to_string()))?;
        let short_key = entry.manifest.short_key().to_string();
        self.client_request(
            &short_key,
            "execute_action",
            serde_json::json!({
                "action": action,
                "pane_id": pane_id.unwrap_or(0),
                "cwd": cwd.unwrap_or(""),
                "payload": base64::engine::general_purpose::STANDARD.encode(payload),
            }),
        )
        .await
    }

    async fn dispatch_operation(
        &self,
        addon_id: &str,
        operation: &str,
        kind: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
        cwd: Option<&str>,
    ) -> Result<serde_json::Value, AddonError> {
        let entry = if addon_id.is_empty() {
            self.entry_for_pane(pane.unwrap_or(""))
                .map_err(|error| AddonError::internal(error.to_string()))?
        } else {
            // Address by pane kind as a fallback: clients (and the web client's
            // pane API) often know only the pane kind, which no longer equals
            // the core addon's short key now that every pane is served by the
            // single `sh.zem.base` addon.
            self.entry_for_id(addon_id)
                .or_else(|_| {
                    pane.filter(|p| !p.is_empty())
                        .ok_or_else(|| anyhow!("no addon with id '{}'", addon_id))
                        .and_then(|p| self.entry_for_pane(p))
                })
                .map_err(|error| AddonError::internal(error.to_string()))?
        };
        let short_key = entry.manifest.short_key().to_string();
        // The addon addresses panes by their manifest name, not by the
        // qualified id the host (and its clients) use.
        let pane_name = pane.map(crate::types::pane_name).unwrap_or_default();
        self.client_request(
            &short_key,
            "execute_pane_operation",
            serde_json::json!({
                "pane_id": pane_id.unwrap_or(0),
                "pane": pane_name,
                "operation": operation,
                "kind": kind,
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
        let manifest_id = {
            let state = self.state();
            let entry = state
                .addons
                .values()
                .find(|entry| {
                    entry.manifest.id == addon_id || entry.manifest.short_key() == addon_id
                })
                .ok_or_else(|| anyhow::anyhow!("addon '{}' not found", addon_id))?;
            if !entry
                .manifest
                .action
                .iter()
                .any(|item| item.id == action_id)
            {
                anyhow::bail!("action '{}' not found in addon '{}'", action_id, addon_id);
            }
            entry.manifest.id.clone()
        };
        self.runtime_actions.lock().await.insert(
            (manifest_id, action_id.to_string(), workspace_id),
            RuntimeAction {
                view,
                options_json: options_json.to_string(),
                badge: None,
                action: action.cloned(),
            },
        );
        Ok(())
    }

    pub async fn clear_workspace_actions(&self, workspace_id: i32) {
        self.runtime_actions
            .lock()
            .await
            .retain(|(_, _, stored_workspace), _| *stored_workspace != workspace_id);
    }

    pub async fn list_addon_meta(&self) -> Vec<AddonMeta> {
        let state = self.state();
        state
            .addons
            .values()
            .map(|entry| AddonMeta {
                id: entry.manifest.id.clone(),
                name: entry.manifest.name.clone(),
                version: entry.manifest.version.clone(),
                description: entry.manifest.description.clone(),
                author: entry.manifest.author.clone(),
                panes: entry
                    .manifest
                    .pane
                    .iter()
                    .map(|pane| AddonPaneInfo {
                        id: pane.id(&entry.manifest.id),
                        name: pane.name.clone(),
                    })
                    .collect(),
            })
            .collect()
    }

    pub async fn get_addon_actions(&self, addon_id: &str, workspace_id: i32) -> Vec<ActionInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let state = self.state();
        let entry =
            match state.addons.values().find(|entry| {
                entry.manifest.id == addon_id || entry.manifest.short_key() == addon_id
            }) {
                Some(entry) => entry,
                None => return Vec::new(),
            };
        entry
            .manifest
            .action
            .iter()
            .map(|action| {
                build_action_info(&entry.manifest.id, action, &runtime_actions, workspace_id)
            })
            .collect()
    }

    pub async fn get_addon_action(
        &self,
        addon_id: &str,
        action_id: &str,
        workspace_id: i32,
    ) -> Option<ActionInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let state = self.state();
        let entry = state.addons.values().find(|entry| {
            entry.manifest.id == addon_id || entry.manifest.short_key() == addon_id
        })?;
        let action = entry
            .manifest
            .action
            .iter()
            .find(|action| action.id == action_id)?;
        Some(build_action_info(
            &entry.manifest.id,
            action,
            &runtime_actions,
            workspace_id,
        ))
    }

    pub async fn get_all_actions(&self, workspace_id: i32) -> HashMap<String, Vec<ActionInfo>> {
        let runtime_actions = self.runtime_actions.lock().await;
        let state = self.state();
        state
            .addons
            .values()
            .map(|entry| {
                let actions = entry
                    .manifest
                    .action
                    .iter()
                    .map(|action| {
                        build_action_info(
                            &entry.manifest.id,
                            action,
                            &runtime_actions,
                            workspace_id,
                        )
                    })
                    .collect();
                (entry.manifest.id.clone(), actions)
            })
            .collect()
    }

    pub async fn get_addon_manifest(&self, addon_id: &str, workspace_id: i32) -> Option<AddonInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let state = self.state();
        let entry = state.addons.values().find(|entry| {
            entry.manifest.id == addon_id || entry.manifest.short_key() == addon_id
        })?;
        let mut collections: Vec<(String, String)> = entry
            .manifest
            .collection
            .iter()
            .map(|collection| (collection.id.clone(), collection.name.clone()))
            .collect();
        let operations =
            build_operations_from_panes(&entry.manifest.id, &entry.manifest.pane, &mut collections);

        Some(AddonInfo {
            id: entry.manifest.id.clone(),
            name: entry.manifest.name.clone(),
            version: entry.manifest.version.clone(),
            description: entry.manifest.description.clone(),
            author: entry.manifest.author.clone(),
            operations,
            collections,
            panes: entry
                .manifest
                .pane
                .iter()
                .map(|pane| AddonPaneInfo {
                    id: pane.id(&entry.manifest.id),
                    name: pane.name.clone(),
                })
                .collect(),
            events: entry
                .manifest
                .event
                .iter()
                .map(|event| EventInfo {
                    event_type: event.event_type.clone(),
                })
                .collect(),
            actions: entry
                .manifest
                .action
                .iter()
                .map(|action| {
                    build_action_info(&entry.manifest.id, action, &runtime_actions, workspace_id)
                })
                .collect(),
            config: entry
                .manifest
                .config
                .iter()
                .map(|field| ConfigFieldInfo {
                    name: field.name.clone(),
                    label: field.label.clone(),
                    field_type: field.r#type.clone(),
                    default_value: field.default.clone(),
                    description: field.description.clone(),
                    choices: field
                        .choice
                        .iter()
                        .map(|choice| ConfigFieldChoiceInfo {
                            value: choice.value.clone(),
                            label: choice.label.clone(),
                        })
                        .collect(),
                })
                .collect(),
        })
    }

    pub async fn list_addons(&self, workspace_id: i32) -> Vec<AddonInfo> {
        let runtime_actions = self.runtime_actions.lock().await;
        let state = self.state();
        state
            .addons
            .values()
            .map(|entry| {
                let mut collections: Vec<(String, String)> = entry
                    .manifest
                    .collection
                    .iter()
                    .map(|collection| (collection.id.clone(), collection.name.clone()))
                    .collect();
                let operations = build_operations_from_panes(
                    &entry.manifest.id,
                    &entry.manifest.pane,
                    &mut collections,
                );
                AddonInfo {
                    id: entry.manifest.id.clone(),
                    name: entry.manifest.name.clone(),
                    version: entry.manifest.version.clone(),
                    description: entry.manifest.description.clone(),
                    author: entry.manifest.author.clone(),
                    operations,
                    collections,
                    panes: entry
                        .manifest
                        .pane
                        .iter()
                        .map(|pane| AddonPaneInfo {
                            id: pane.id(&entry.manifest.id),
                            name: pane.name.clone(),
                        })
                        .collect(),
                    events: entry
                        .manifest
                        .event
                        .iter()
                        .map(|event| EventInfo {
                            event_type: event.event_type.clone(),
                        })
                        .collect(),
                    actions: entry
                        .manifest
                        .action
                        .iter()
                        .map(|action| {
                            build_action_info(
                                &entry.manifest.id,
                                action,
                                &runtime_actions,
                                workspace_id,
                            )
                        })
                        .collect(),
                    config: entry
                        .manifest
                        .config
                        .iter()
                        .map(|field| ConfigFieldInfo {
                            name: field.name.clone(),
                            label: field.label.clone(),
                            field_type: field.r#type.clone(),
                            default_value: field.default.clone(),
                            description: field.description.clone(),
                            choices: field
                                .choice
                                .iter()
                                .map(|choice| ConfigFieldChoiceInfo {
                                    value: choice.value.clone(),
                                    label: choice.label.clone(),
                                })
                                .collect(),
                        })
                        .collect(),
                }
            })
            .collect()
    }
}
