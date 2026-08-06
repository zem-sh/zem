use serde_json::json;
use zem_addon_sdk::Pane;

use crate::routes;

/// Add all mutation handlers to the pane.
pub fn register(pane: Pane) -> Pane {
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

            Ok(json!({ "success": true }))
        }
    })
}
