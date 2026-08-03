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
            ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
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
            ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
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
            ctx.validate_path_access(path, user_uuid).await.map_err(|e| e.to_string())?;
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
            ctx.validate_path_access(from, user_uuid).await.map_err(|e| e.to_string())?;
            let to = p.get("to").and_then(|v| v.as_str()).unwrap_or("");
            ctx.validate_path_access(to, user_uuid).await.map_err(|e| e.to_string())?;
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
            ctx.set_global_data("connections", &data).await.map_err(|e| e.to_string())?;
            Ok(json!({ "success": true }))
        }
    })
}
