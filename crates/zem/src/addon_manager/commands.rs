use std::collections::HashMap;

use anyhow::Result;
use base64::Engine;

use super::manifest::{
    AddonBackendOperation, AddonConfigField, AddonManifest, AddonOperation, AddonOperationParam,
    AddonPane, OperationKind, OperationScope,
};
use super::{
    StatusInfo, AddonError, AddonInfo, AddonManager, AddonPaneInfo, AddonVariantInfo,
    ConfigFieldChoiceInfo, ConfigFieldInfo, EventInfo, OperationInfo, OperationParamChoiceInfo,
    OperationParamInfo, RuntimeStatus, StatusBadge, StatusElement,
};

pub struct AddonMeta {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    /// Source repository declared in the addon manifest, if any.
    pub repository: String,
    pub panes: Vec<AddonPaneInfo>,
}

#[derive(Debug, Clone, Copy)]
pub enum OperationDispatch<'a> {
    Backend { scope: OperationScope },
    Pane { pane: &'a str, pane_id: Option<i32> },
}

/// Parsed response envelope from an add-on operation RPC.
pub struct OperationResponse {
    pub is_final: bool,
    pub payload: String,
    pub error: Option<AddonError>,
}

fn parse_operation_error(value: Option<&serde_json::Value>) -> Option<AddonError> {
    match value {
        Some(value) if value.is_object() => Some(
            serde_json::from_value(value.clone())
                .unwrap_or_else(|_| AddonError::internal("malformed addon error")),
        ),
        Some(value) if value.is_string() => {
            let message = value.as_str().unwrap_or("");
            if message.is_empty() {
                None
            } else {
                Some(AddonError::from(message.to_string()))
            }
        }
        _ => None,
    }
}

/// Decode the shared `{is_final, payload, error}` envelope returned by add-on
/// operation handlers. Malformed base64 is an error, never an empty success.
pub fn parse_operation_response(
    value: &serde_json::Value,
) -> Result<OperationResponse, AddonError> {
    let is_final = value
        .get("is_final")
        .and_then(|value| value.as_bool())
        .unwrap_or(true);
    let payload_str = value
        .get("payload")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    let error = parse_operation_error(value.get("error"));
    let payload = if payload_str.is_empty() {
        String::new()
    } else {
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(payload_str)
            .map_err(|_| AddonError::internal("addon response payload is not valid base64"))?;
        String::from_utf8_lossy(&decoded).to_string()
    };
    Ok(OperationResponse {
        is_final,
        payload,
        error,
    })
}

fn find_runtime_status<'a>(
    runtime_statuses: &'a HashMap<(String, String), RuntimeStatus>,
    manifest_id: &str,
    status_id: &str,
) -> Option<&'a RuntimeStatus> {
    runtime_statuses.get(&(manifest_id.to_string(), status_id.to_string()))
}

fn build_status_info(
    manifest_id: &str,
    status: &super::manifest::AddonStatus,
    runtime_statuses: &HashMap<(String, String), RuntimeStatus>,
) -> StatusInfo {
    let runtime = find_runtime_status(runtime_statuses, manifest_id, &status.id);
    StatusInfo {
        id: status.id.clone(),
        title: status.title.clone(),
        icon: status.icon.clone(),
        description: status.description.clone(),
        requires_write: status.requires_write,
        location: status.location.clone(),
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
        ui_action: runtime.and_then(|value| value.ui_action.clone()),
        executable: status.executable || runtime.and_then(|value| value.ui_action.as_ref()).is_some(),
    }
}

fn operation_param_info(param: &AddonOperationParam) -> OperationParamInfo {
    OperationParamInfo {
        name: param.name.clone(),
        param_type: param.param_type.as_str().to_string(),
        title: param.title.clone(),
        description: param.description.clone(),
        required: param.required,
        default: param.default.clone(),
        placeholder: param.placeholder.clone(),
        choices: param
            .choice
            .iter()
            .map(|choice| OperationParamChoiceInfo {
                value: choice.value.clone(),
                label: if choice.label.is_empty() {
                    choice.value.clone()
                } else {
                    choice.label.clone()
                },
            })
            .collect(),
    }
}

fn operation_info(operation: &AddonOperation, pane: &str, kind: OperationKind) -> OperationInfo {
    OperationInfo {
        name: operation.name.clone(),
        kind,
        description: operation.description.clone(),
        scope: "pane".to_string(),
        pane: pane.to_string(),
        requires_instance: Some(operation.requires_instance),
        title: operation.title.clone(),
        icon: operation.icon.clone(),
        params: operation.params.iter().map(operation_param_info).collect(),
    }
}

fn backend_operation_info(operation: &AddonBackendOperation, kind: OperationKind) -> OperationInfo {
    OperationInfo {
        name: operation.name.clone(),
        kind,
        description: operation.description.clone(),
        scope: operation.scope.as_str().to_string(),
        pane: String::new(),
        requires_instance: None,
        title: operation.title.clone(),
        icon: operation.icon.clone(),
        params: operation.params.iter().map(operation_param_info).collect(),
    }
}

fn build_pane_info(addon_id: &str, pane: &AddonPane) -> AddonPaneInfo {
    AddonPaneInfo {
        id: pane.id(addon_id),
        name: pane.name.clone(),
        variants: pane
            .variant
            .iter()
            .map(|variant| AddonVariantInfo {
                id: variant.id.clone(),
                title: if variant.title.is_empty() {
                    variant.id.clone()
                } else {
                    variant.title.clone()
                },
                icon: variant.icon.clone(),
                description: variant.description.clone(),
                params: variant.params_json(),
            })
            .collect(),
    }
}

fn build_config_field_info(addon_id: &str, field: &AddonConfigField) -> ConfigFieldInfo {
    ConfigFieldInfo {
        name: field.name.clone(),
        label: field.label.clone(),
        field_type: field.r#type.clone(),
        default_value: field.default.clone(),
        description: field.description.clone(),
        pane: if field.pane.is_empty() {
            String::new()
        } else {
            crate::types::pane_id(addon_id, &field.pane)
        },
        section: field.section.clone(),
        group: field.group.clone(),
        choices: field
            .choice
            .iter()
            .map(|choice| ConfigFieldChoiceInfo {
                value: choice.value.clone(),
                label: choice.label.clone(),
            })
            .collect(),
    }
}

fn build_operations(
    addon_id: &str,
    manifest: &AddonManifest,
    collections: &mut Vec<(String, String)>,
) -> Vec<OperationInfo> {
    let mut operations: Vec<OperationInfo> = manifest
        .query
        .iter()
        .map(|operation| backend_operation_info(operation, OperationKind::Query))
        .chain(
            manifest
                .mutation
                .iter()
                .map(|operation| backend_operation_info(operation, OperationKind::Mutation)),
        )
        .collect();

    for pane in &manifest.pane {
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
            });
        }

        // Enqueue while the catalog is locked so unload/reload cannot route an
        // observation to an entry that has already been replaced. No RPC await.
        let state = self.state();
        for entry in state.addons.values() {
            entry.enqueue_app_event(event_type, payload);
        }
    }

    pub async fn execute_addon_operation(
        &self,
        addon_id: &str,
        operation: &str,
        kind: OperationKind,
        payload: &[u8],
        target: OperationDispatch<'_>,
        cwd: Option<&str>,
        context: &zem_addon_protocol::ExecutionContext,
    ) -> Result<serde_json::Value, AddonError> {
        let entry = {
            let state = self.state();
            state
                .addons
                .values()
                .find(|entry| entry.manifest.id == addon_id)
                .cloned()
                .ok_or_else(|| AddonError::internal(format!("no addon with id '{}'", addon_id)))?
        };
        let short_key = entry.manifest.short_key().to_string();
        let encoded = base64::engine::general_purpose::STANDARD.encode(payload);

        let (method, params) = match target {
            OperationDispatch::Backend { scope } => (
                "execute_backend_operation",
                serde_json::json!({
                    "operation": operation,
                    "kind": kind.as_str(),
                    "scope": scope.as_str(),
                    "cwd": cwd.unwrap_or(""),
                    "payload": encoded,
                    "context": context,
                }),
            ),
            OperationDispatch::Pane { pane, pane_id } => {
                // The addon addresses panes by their manifest name, not by the
                // qualified id the host (and its clients) use.
                let mut params = serde_json::json!({
                    "pane": crate::types::pane_name(pane),
                    "operation": operation,
                    "kind": kind.as_str(),
                    "cwd": cwd.unwrap_or(""),
                    "payload": encoded,
                    "context": context,
                });
                if let Some(pane_id) = pane_id {
                    params["pane_id"] = serde_json::json!(pane_id);
                }
                ("execute_pane_operation", params)
            }
        };

        self.client_request(&short_key, method, params).await
    }

    /// Verify that an add-on declares a pane-independent operation with the
    /// requested kind and scope. Shared by task validation and task execution.
    pub async fn validate_backend_operation(
        &self,
        addon_id: &str,
        kind: OperationKind,
        scope: OperationScope,
        operation: &str,
    ) -> std::result::Result<(), String> {
        let info = self
            .get_addon_manifest(addon_id)
            .await
            .ok_or_else(|| format!("unknown addon '{addon_id}'"))?;
        let declared = info.operations.iter().any(|candidate| {
            candidate.kind == kind
                && candidate.scope == scope.as_str()
                && candidate.name == operation
                && candidate.pane.is_empty()
        });
        if !declared {
            return Err(format!(
                "addon '{addon_id}' does not declare {} '{}' with scope '{}'",
                kind.as_str(),
                operation,
                scope.as_str()
            ));
        }
        Ok(())
    }

    pub async fn execute_addon_status(
        &self,
        addon_id: &str,
        status: &str,
        payload: &[u8],
        pane_id: Option<i32>,
        cwd: Option<&str>,
        context: &zem_addon_protocol::ExecutionContext,
    ) -> Result<serde_json::Value, AddonError> {
        let entry = self
            .entry_for_id(addon_id)
            .map_err(|error| AddonError::internal(error.to_string()))?;
        let short_key = entry.manifest.short_key().to_string();
        let mut params = serde_json::json!({
            "status": status,
            "cwd": cwd.unwrap_or(""),
            "payload": base64::engine::general_purpose::STANDARD.encode(payload),
            "context": context,
        });
        if let Some(pane_id) = pane_id {
            params["pane_id"] = serde_json::json!(pane_id);
        }
        self.client_request(&short_key, "execute_status", params)
            .await
    }

    pub async fn update_status(
        &self,
        addon_id: &str,
        status_id: &str,
        view: Vec<StatusElement>,
        options_json: &str,
        ui_action: Option<&serde_json::Value>,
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
                .status
                .iter()
                .any(|item| item.id == status_id)
            {
                anyhow::bail!("status '{}' not found in addon '{}'", status_id, addon_id);
            }
            entry.manifest.id.clone()
        };
        self.runtime_statuses.lock().await.insert(
            (manifest_id, status_id.to_string()),
            RuntimeStatus {
                view,
                options_json: options_json.to_string(),
                badge: None,
                ui_action: ui_action.cloned(),
            },
        );
        Ok(())
    }

    pub async fn clear_runtime_statuses(&self) {
        self.runtime_statuses.lock().await.clear();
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
                repository: entry.manifest.repository.clone(),
                panes: entry
                    .manifest
                    .pane
                    .iter()
                    .map(|pane| build_pane_info(&entry.manifest.id, pane))
                    .collect(),
            })
            .collect()
    }

    pub async fn get_addon_statuses(&self, addon_id: &str) -> Vec<StatusInfo> {
        let runtime_statuses = self.runtime_statuses.lock().await;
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
            .status
            .iter()
            .map(|status| build_status_info(&entry.manifest.id, status, &*runtime_statuses))
            .collect()
    }

    pub async fn get_addon_status(&self, addon_id: &str, status_id: &str) -> Option<StatusInfo> {
        let runtime_statuses = self.runtime_statuses.lock().await;
        let state = self.state();
        let entry = state.addons.values().find(|entry| {
            entry.manifest.id == addon_id || entry.manifest.short_key() == addon_id
        })?;
        let status = entry
            .manifest
            .status
            .iter()
            .find(|status| status.id == status_id)?;
        Some(build_status_info(
            &entry.manifest.id,
            status,
            &*runtime_statuses,
        ))
    }

    pub async fn get_all_statuses(&self) -> HashMap<String, Vec<StatusInfo>> {
        let runtime_statuses = self.runtime_statuses.lock().await;
        let state = self.state();
        state
            .addons
            .values()
            .map(|entry| {
                let statuses = entry
                    .manifest
                    .status
                    .iter()
                    .map(|status| build_status_info(&entry.manifest.id, status, &*runtime_statuses))
                    .collect();
                (entry.manifest.id.clone(), statuses)
            })
            .collect()
    }

    pub async fn get_addon_manifest(&self, addon_id: &str) -> Option<AddonInfo> {
        let runtime_statuses = self.runtime_statuses.lock().await;
        let state = self.state();
        let entry = state
            .addons
            .values()
            .find(|entry| entry.manifest.id == addon_id)?;
        let mut collections: Vec<(String, String)> = entry
            .manifest
            .collection
            .iter()
            .map(|collection| (collection.id.clone(), collection.name.clone()))
            .collect();
        let operations = build_operations(&entry.manifest.id, &entry.manifest, &mut collections);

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
                .map(|pane| build_pane_info(&entry.manifest.id, pane))
                .collect(),
            events: entry
                .manifest
                .event
                .iter()
                .map(|event| EventInfo {
                    event_type: event.event_type.clone(),
                })
                .collect(),
            statuses: entry
                .manifest
                .status
                .iter()
                .map(|status| build_status_info(&entry.manifest.id, status, &*runtime_statuses))
                .collect(),
            config: entry
                .manifest
                .config
                .iter()
                .map(|field| build_config_field_info(&entry.manifest.id, field))
                .collect(),
        })
    }

    pub async fn list_addons(&self) -> Vec<AddonInfo> {
        let runtime_statuses = self.runtime_statuses.lock().await;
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
                let operations =
                    build_operations(&entry.manifest.id, &entry.manifest, &mut collections);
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
                        .map(|pane| build_pane_info(&entry.manifest.id, pane))
                        .collect(),
                    events: entry
                        .manifest
                        .event
                        .iter()
                        .map(|event| EventInfo {
                            event_type: event.event_type.clone(),
                        })
                        .collect(),
                    statuses: entry
                        .manifest
                        .status
                        .iter()
                        .map(|status| {
                            build_status_info(&entry.manifest.id, status, &*runtime_statuses)
                        })
                        .collect(),
                    config: entry
                        .manifest
                        .config
                        .iter()
                        .map(|field| build_config_field_info(&entry.manifest.id, field))
                        .collect(),
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod operation_discovery_tests {
    use super::*;

    #[test]
    fn discovery_shapes_top_level_and_pane_operations() {
        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[query]]
name = "status"
scope = "session"

[[query]]
name = "status"
scope = "server"

[[pane]]
name = "repo"

[[pane.query]]
name = "kind_only"
requires_instance = false

[[pane.query]]
name = "instance"
requires_instance = true
"#,
        )
        .unwrap();
        let mut collections = Vec::new();
        let operations = build_operations(&manifest.id, &manifest, &mut collections);
        let statuses: Vec<_> = operations
            .iter()
            .filter(|operation| operation.name == "status")
            .collect();
        assert_eq!(statuses.len(), 2);
        assert_eq!(
            statuses
                .iter()
                .map(|operation| operation.scope.as_str())
                .collect::<Vec<_>>(),
            vec!["session", "server"]
        );
        for status in statuses {
            assert!(status.pane.is_empty());
            assert_eq!(status.requires_instance, None);
        }

        let kind_only = operations
            .iter()
            .find(|operation| operation.name == "kind_only")
            .unwrap();
        assert_eq!(kind_only.scope, "pane");
        assert_eq!(kind_only.pane, "com.example.repo:repo");
        assert_eq!(kind_only.requires_instance, Some(false));

        let instance = operations
            .iter()
            .find(|operation| operation.name == "instance")
            .unwrap();
        assert_eq!(instance.requires_instance, Some(true));
    }

    #[test]
    fn discovery_exposes_operation_parameter_schema() {
        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[mutation]]
name = "create_worktree"
scope = "server"
title = "Create worktree"

[[mutation.params]]
name = "path"
type = "string"
title = "Worktree path"
required = true

[[mutation.params]]
name = "mode"
type = "select"
default = "worktree"

[[mutation.params.choice]]
value = "worktree"
label = "Worktree"

[[mutation.params.choice]]
value = "clone"
"#,
        )
        .unwrap();
        let mut collections = Vec::new();
        let operations = build_operations(&manifest.id, &manifest, &mut collections);
        let operation = operations
            .iter()
            .find(|operation| operation.name == "create_worktree")
            .unwrap();
        assert_eq!(operation.title, "Create worktree");
        assert_eq!(operation.params.len(), 2);
        assert_eq!(operation.params[0].name, "path");
        assert_eq!(operation.params[0].param_type, "string");
        assert!(operation.params[0].required);
        assert_eq!(operation.params[1].param_type, "select");
        assert_eq!(operation.params[1].choices[0].value, "worktree");
        assert_eq!(operation.params[1].choices[0].label, "Worktree");
        assert_eq!(operation.params[1].choices[1].label, "clone");
    }

    #[tokio::test]
    async fn backend_operation_dispatches_by_exact_addon_id_without_panes() {
        use crate::addon_manager::{AddonEntry, JsonClient};
        use base64::Engine;
        use std::path::PathBuf;
        use std::sync::Arc;
        use tokio::io::BufReader;
        use tokio::net::UnixListener;
        use zem_addon_protocol::framing::{read_message, write_message};
        use zem_addon_protocol::{ExecutionContext, JsonMessage};

        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[query]]
name = "status"
scope = "server"
"#,
        )
        .unwrap();
        manifest.validate_compatibility().unwrap();

        let path = std::env::temp_dir().join(format!("{}.sock", uuid::Uuid::new_v4()));
        let listener = UnixListener::bind(&path).unwrap();
        let manager = AddonManager::empty();
        manager.state().addons.insert(
            manifest.short_key().to_string(),
            Arc::new(AddonEntry {
                manifest,
                dir: PathBuf::new(),
                fingerprint: None,
                child: tokio::sync::Mutex::new(None),
                client: JsonClient::new(path.to_string_lossy().into_owned()),
                input_client: JsonClient::new(path.to_string_lossy().into_owned()),
                app_events: None,
            }),
        );

        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let request = read_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(request.method.as_deref(), Some("execute_backend_operation"));
            let params = request.params.unwrap();
            assert_eq!(params["scope"], "server");
            assert_eq!(params["operation"], "status");
            assert_eq!(params["kind"], "query");
            assert_eq!(params["cwd"], "");
            assert!(params.get("pane").is_none());
            assert!(params.get("pane_id").is_none());
            let payload = base64::engine::general_purpose::STANDARD.encode(br#"{"ok":true}"#);
            write_message(
                &mut writer,
                &JsonMessage::response(
                    request.id,
                    serde_json::json!({
                        "is_final": true,
                        "payload": payload,
                        "error": "",
                    }),
                ),
            )
            .await
            .unwrap();
        });

        let context = ExecutionContext {
            caller: None,
            session_id: None,
        };
        let result = manager
            .execute_addon_operation(
                "com.example.repo",
                "status",
                OperationKind::Query,
                b"{}",
                OperationDispatch::Backend {
                    scope: OperationScope::Server,
                },
                None,
                &context,
            )
            .await
            .unwrap();
        assert_eq!(result["is_final"], true);
        server.await.unwrap();

        // Only the exact manifest id resolves; the short key is not an operation id.
        let short_key_result = manager
            .execute_addon_operation(
                "repo",
                "status",
                OperationKind::Query,
                b"{}",
                OperationDispatch::Backend {
                    scope: OperationScope::Server,
                },
                None,
                &context,
            )
            .await;
        assert!(short_key_result.is_err());

        let _ = std::fs::remove_file(&path);
    }
    #[tokio::test]
    async fn kind_only_pane_dispatch_omits_pane_id() {
        use crate::addon_manager::{AddonEntry, JsonClient};
        use base64::Engine;
        use std::path::PathBuf;
        use std::sync::Arc;
        use tokio::io::BufReader;
        use tokio::net::UnixListener;
        use zem_addon_protocol::framing::{read_message, write_message};
        use zem_addon_protocol::{ExecutionContext, JsonMessage};

        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[pane]]
name = "repo"

[[pane.query]]
name = "kind_only"
requires_instance = false
"#,
        )
        .unwrap();
        let path = std::env::temp_dir().join(format!("{}.sock", uuid::Uuid::new_v4()));
        let listener = UnixListener::bind(&path).unwrap();
        let manager = AddonManager::empty();
        manager.state().addons.insert(
            manifest.short_key().to_string(),
            Arc::new(AddonEntry {
                manifest,
                dir: PathBuf::new(),
                fingerprint: None,
                child: tokio::sync::Mutex::new(None),
                client: JsonClient::new(path.to_string_lossy().into_owned()),
                input_client: JsonClient::new(path.to_string_lossy().into_owned()),
                app_events: None,
            }),
        );
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let request = read_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(request.method.as_deref(), Some("execute_pane_operation"));
            let params = request.params.unwrap();
            assert_eq!(params["pane"], "repo");
            assert_eq!(params["operation"], "kind_only");
            assert!(params.get("pane_id").is_none());
            let payload = base64::engine::general_purpose::STANDARD.encode(br#"{"ok":true}"#);
            write_message(
                &mut writer,
                &JsonMessage::response(
                    request.id,
                    serde_json::json!({
                        "is_final": true,
                        "payload": payload,
                        "error": "",
                    }),
                ),
            )
            .await
            .unwrap();
        });

        let context = ExecutionContext {
            caller: None,
            session_id: None,
        };
        let result = manager
            .execute_addon_operation(
                "com.example.repo",
                "kind_only",
                OperationKind::Query,
                b"{}",
                OperationDispatch::Pane {
                    pane: "com.example.repo:repo",
                    pane_id: None,
                },
                None,
                &context,
            )
            .await
            .unwrap();
        assert_eq!(result["is_final"], true);
        server.await.unwrap();
        let _ = std::fs::remove_file(&path);
    }
    #[tokio::test]
    async fn crashed_addon_operation_marks_dead_and_is_not_retried() {
        use base64::Engine;
        use std::sync::Arc;
        use tokio::io::BufReader;
        use tokio::net::UnixListener;
        use zem_addon_protocol::framing::read_message;
        use zem_addon_protocol::ExecutionContext;

        let manifest: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[query]]
name = "status"
scope = "server"
"#,
        )
        .unwrap();
        let socket = std::env::temp_dir().join(format!("zr-{}.sock", uuid::Uuid::new_v4()));
        let listener = Arc::new(UnixListener::bind(&socket).unwrap());
        let listener_clone = listener.clone();
        let server = tokio::spawn(async move {
            let (stream, _) = listener_clone.accept().await.unwrap();
            let mut reader = BufReader::new(stream);
            let request = read_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(request.method.as_deref(), Some("execute_backend_operation"));
            let payload = request
                .params
                .as_ref()
                .and_then(|params| params.get("payload"))
                .and_then(|value| value.as_str())
                .unwrap();
            assert_eq!(
                base64::engine::general_purpose::STANDARD
                    .decode(payload)
                    .unwrap(),
                b"{}"
            );
            // Drop the connection without a reply: the operation may have
            // executed, so the host must not transparently retry it.
        });
        let manager = AddonManager::empty();
        manager.register_manifest_with_socket_for_test(
            manifest,
            socket.to_string_lossy().into_owned(),
        );
        let context = ExecutionContext {
            caller: None,
            session_id: None,
        };
        let first = manager
            .execute_addon_operation(
                "com.example.repo",
                "status",
                OperationKind::Query,
                b"{}",
                OperationDispatch::Backend {
                    scope: OperationScope::Server,
                },
                None,
                &context,
            )
            .await
            .unwrap_err();
        assert_eq!(first.code, zem_addon_protocol::ERR_ADDON_PROCESS_DEAD);
        assert!(manager.is_dead("repo").await);
        server.await.unwrap();

        let second = manager
            .execute_addon_operation(
                "com.example.repo",
                "status",
                OperationKind::Query,
                b"{}",
                OperationDispatch::Backend {
                    scope: OperationScope::Server,
                },
                None,
                &context,
            )
            .await
            .unwrap_err();
        assert_eq!(second.code, zem_addon_protocol::ERR_ADDON_PROCESS_DEAD);
        assert!(second.message.contains("unavailable"));
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(100), listener.accept())
                .await
                .is_err(),
            "a dead addon must not receive a retried operation"
        );
        let _ = std::fs::remove_file(&socket);
    }

    #[tokio::test]
    async fn backend_operation_validation_follows_manifest_unload_and_replacement() {
        let manager = AddonManager::empty();
        let v1: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.0.0"

[[query]]
name = "status"
scope = "server"
"#,
        )
        .unwrap();
        manager.register_manifest_for_test(v1);
        manager
            .validate_backend_operation(
                "com.example.repo",
                OperationKind::Query,
                OperationScope::Server,
                "status",
            )
            .await
            .unwrap();

        manager.hot_unload_addon("com.example.repo").await.unwrap();
        let after_unload = manager
            .validate_backend_operation(
                "com.example.repo",
                OperationKind::Query,
                OperationScope::Server,
                "status",
            )
            .await
            .unwrap_err();
        assert!(
            after_unload.contains("unknown addon"),
            "got: {after_unload}"
        );

        let v2: AddonManifest = toml::from_str(
            r#"
id = "com.example.repo"
name = "repo"
version = "1.1.0"

[[query]]
name = "status_v2"
scope = "server"
"#,
        )
        .unwrap();
        manager.register_manifest_for_test(v2);
        manager
            .validate_backend_operation(
                "com.example.repo",
                OperationKind::Query,
                OperationScope::Server,
                "status_v2",
            )
            .await
            .unwrap();
        let stale = manager
            .validate_backend_operation(
                "com.example.repo",
                OperationKind::Query,
                OperationScope::Server,
                "status",
            )
            .await
            .unwrap_err();
        assert!(stale.contains("does not declare"), "got: {stale}");
    }
}
