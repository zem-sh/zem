use anyhow::Result;

use zem_common::proto_addon_lifecycle::{
    AppEventRequest, CommandRequest, CommandResponse,
};

use super::{AddonManager, AddonInfo, CommandInfo, EventInfo};

impl AddonManager {
    pub async fn fire_app_event(&self, event_type: &str, payload: &serde_json::Value) {
        let payload_bytes = serde_json::to_vec(payload).unwrap_or_default();
        for entry in self.addons.values() {
            let mut client = entry.client.clone();
            let _ = client
                .on_app_event(AppEventRequest {
                    event_type: event_type.to_string(),
                    payload: payload_bytes.clone(),
                })
                .await;
        }
    }

    pub async fn execute_command(
        &self,
        pane: &str,
        pane_id: i32,
        command: &str,
        payload: &[u8],
    ) -> Result<tonic::Streaming<CommandResponse>> {
        let entry = self.entry_for_pane(pane)?;
        let mut client = entry.client.clone();
        let stream = client
            .execute_command(CommandRequest {
                pane_id,
                command: command.to_string(),
                payload: payload.to_vec(),
                pane: pane.to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("execute_command failed: {}", e))?
            .into_inner();
        Ok(stream)
    }

    pub async fn execute_addon_command(
        &self,
        addon_id: &str,
        command: &str,
        payload: &[u8],
        pane: Option<&str>,
        pane_id: Option<i32>,
    ) -> Result<tonic::Streaming<CommandResponse>> {
        let entry = self.entry_for_id(addon_id)?;
        let mut client = entry.client.clone();
        let stream = client
            .execute_command(CommandRequest {
                pane_id: pane_id.unwrap_or(0),
                command: command.to_string(),
                payload: payload.to_vec(),
                pane: pane.unwrap_or("").to_string(),
            })
            .await
            .map_err(|e| anyhow::anyhow!("execute_addon_command failed: {}", e))?
            .into_inner();
        Ok(stream)
    }

    pub fn list_addons(&self) -> Vec<AddonInfo> {
        self.addons
            .values()
            .map(|entry| {
                let mut commands: Vec<CommandInfo> = entry.manifest.command.iter().map(|c| CommandInfo {
                    name: c.name.clone(),
                    description: c.description.clone(),
                    pane: String::new(),
                }).collect();
                let mut collections: Vec<(String, String)> = entry.manifest.collection.iter().map(|c| (c.id.clone(), c.name.clone())).collect();
                for pane in &entry.manifest.pane {
                    for cmd in &pane.command {
                        commands.push(CommandInfo {
                            name: cmd.name.clone(),
                            description: cmd.description.clone(),
                            pane: pane.name.clone(),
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
                }
            })
            .collect()
    }
}
