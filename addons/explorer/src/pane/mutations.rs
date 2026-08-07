use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde_json::json;
use zem_addon_sdk::Pane;

use crate::routes;

/// The connection identity of an explorer state: `type|connectionId`. Used to
/// detect when the active connection changes so the pane's dynamic name/icon
/// only update on actual connection switches, not on every navigation.
fn conn_key(state: &serde_json::Value) -> String {
    let t = state.get("type").and_then(|v| v.as_str()).unwrap_or("");
    let id = state.get("connectionId").and_then(|v| v.as_str()).unwrap_or("");
    format!("{}|{}", t, id)
}

/// Add all mutation handlers to the pane.
pub fn register(pane: Pane) -> Pane {
    // Per-process memory of the last connection key written to each pane's
    // dynamic name/icon (see `save_state`): updates only happen when the
    // connection actually changed, and a fresh addon process backfills the
    // temp name/icon on the first `save_state` for a pane already on a
    // connection (e.g. right after the addon is updated/redeployed).
    let last_conn: Arc<Mutex<HashMap<i32, String>>> =
        Arc::new(Mutex::new(HashMap::new()));
    pane.mutation("write_file", move |req, ctx| {
        let ctx = ctx.clone();
        let p = req.payload.clone();
        async move {
            let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
            let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
            ctx.validate_path_access(path, user_uuid)
                .await
                .map_err(|e| e.to_string())?;
            routes::write_file(&p).await?;
            Ok(json!({ "success": true }))
        }
    })
    .mutation("create_directory", move |req, ctx| {
        let ctx = ctx.clone();
        let p = req.payload.clone();
        async move {
            let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
            let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
            ctx.validate_path_access(path, user_uuid)
                .await
                .map_err(|e| e.to_string())?;
            routes::create_directory(&p).await?;
            Ok(json!({ "success": true }))
        }
    })
    .mutation("delete_entry", move |req, ctx| {
        let ctx = ctx.clone();
        let p = req.payload.clone();
        async move {
            let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
            let path = p.get("path").and_then(|v| v.as_str()).unwrap_or("");
            ctx.validate_path_access(path, user_uuid)
                .await
                .map_err(|e| e.to_string())?;
            routes::delete_entry(&p).await?;
            Ok(json!({ "success": true }))
        }
    })
    .mutation("rename_entry", move |req, ctx| {
        let ctx = ctx.clone();
        let p = req.payload.clone();
        async move {
            let user_uuid = p.get("user_uuid").and_then(|v| v.as_str()).unwrap_or("");
            let from = p.get("from").and_then(|v| v.as_str()).unwrap_or("");
            ctx.validate_path_access(from, user_uuid)
                .await
                .map_err(|e| e.to_string())?;
            let to = p.get("to").and_then(|v| v.as_str()).unwrap_or("");
            ctx.validate_path_access(to, user_uuid)
                .await
                .map_err(|e| e.to_string())?;
            routes::rename_entry(&p).await?;
            Ok(json!({ "success": true }))
        }
    })
    .mutation("save_connections", move |req, ctx| {
        let ctx = ctx.clone();
        let p = req.payload.clone();
        async move {
            let connections = p.get("connections").ok_or("connections is required")?;
            let data = serde_json::to_vec(connections).map_err(|e| e.to_string())?;
            ctx.set_global_data("connections", &data)
                .await
                .map_err(|e| e.to_string())?;
            Ok(json!({ "success": true }))
        }
    })
    .mutation("save_state", move |req, ctx| {
        let ctx = ctx.clone();
        let p = req.payload.clone();
        let pane_id = req.pane_id;
        let last_conn = last_conn.clone();
        async move {
            if pane_id <= 0 {
                return Err("pane_id is required".to_string().into());
            }
            let state = p.get("state").cloned().ok_or("state is required")?;

            // Track the pane's current directory in the `panes.cwd` column (like
            // the terminal addon), but only for local browsing — a remote SFTP/S3
            // path is meaningless on this machine and would confuse `cwd_changed`
            // listeners (e.g. the version-control addon).
            let is_local = state
                .get("type")
                .and_then(|v| v.as_str())
                .map(|t| t == "local")
                .unwrap_or(true);
            let path = state.get("path").and_then(|v| v.as_str()).unwrap_or("");
            if is_local && !path.is_empty() {
                ctx.set_cwd(pane_id, path)
                    .await
                    .map_err(|e| e.to_string())?;
            }

            // Persist the last connection + current directory into the pane's
            // `extra` (merging so existing keys like `launch` survive). The host
            // returns `extra` to the frontend as `params`, so on a page refresh
            // the pane can reconnect to the same connection at the same folder.
            let mut extra = ctx
                .get_extra_json(pane_id)
                .await
                .map_err(|e| e.to_string())?;
            if let Some(obj) = extra.as_object_mut() {
                obj.insert("explorer".to_string(), state.clone());
            } else {
                extra = json!({ "explorer": state.clone() });
            }
            ctx.set_extra(pane_id, &extra)
                .await
                .map_err(|e| e.to_string())?;

            // Drive the pane's dynamic display name/icon from the active
            // connection (the user-set manual name/icon always wins on the
            // host). Update only when the connection key differs from the last
            // one written in this process, so plain navigation doesn't
            // broadcast pane updates — while a fresh addon process backfills
            // the temp name/icon for a pane already on a connection.
            let key = conn_key(&state);
            let changed = {
                let mut map = last_conn.lock().unwrap_or_else(|e| e.into_inner());
                map.insert(pane_id, key.clone()) != Some(key)
            };
            if changed {
                let remote_type = state
                    .get("type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("local");
                let connection_id = state
                    .get("connectionId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if remote_type != "local" && !connection_id.is_empty() {
                    let label = ctx
                        .get_global_data("connections")
                        .await
                        .ok()
                        .and_then(|d| serde_json::from_slice::<serde_json::Value>(&d).ok())
                        .and_then(|v| v.as_array().cloned())
                        .and_then(|arr| {
                            arr.into_iter()
                                .find(|c| c.get("id").and_then(|i| i.as_str()) == Some(connection_id))
                        })
                        .and_then(|c| c.get("label").and_then(|l| l.as_str()).map(String::from))
                        .unwrap_or_else(|| remote_type.to_string());
                    ctx.set_temp_name(pane_id, &label)
                        .await
                        .map_err(|e| e.to_string())?;
                    ctx.set_temp_icon(pane_id, "nerd:server")
                        .await
                        .map_err(|e| e.to_string())?;
                } else {
                    // Back to local browsing — clear the dynamic name/icon so
                    // the pane falls back to its own defaults.
                    ctx.set_temp_name(pane_id, "")
                        .await
                        .map_err(|e| e.to_string())?;
                    ctx.set_temp_icon(pane_id, "")
                        .await
                        .map_err(|e| e.to_string())?;
                }
            }

            Ok(json!({ "success": true }))
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conn_key_identifies_the_connection() {
        let local = json!({ "type": "local", "connectionId": null });
        let sftp_a = json!({ "type": "sftp", "connectionId": "conn-1" });
        let sftp_b = json!({ "type": "sftp", "connectionId": "conn-2" });
        let s3 = json!({ "type": "s3", "connectionId": "conn-1" });

        assert_eq!(conn_key(&local), "local|");
        assert_eq!(conn_key(&sftp_a), "sftp|conn-1");
        assert_ne!(conn_key(&sftp_a), conn_key(&sftp_b));
        assert_ne!(conn_key(&sftp_a), conn_key(&s3));
        assert_ne!(conn_key(&s3), conn_key(&local));
    }
}
