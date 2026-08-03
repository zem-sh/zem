use std::sync::Arc;

use serde_json::json;
use zem_addon_sdk::Pane;

use crate::stats;

/// Add all query handlers to the pane.
pub fn register(pane: Pane, state: Arc<stats::State>) -> Pane {
    let s1 = state.clone();
    let s2 = state.clone();

    pane.query("get_stats", move |_req, _ctx| {
        let state = s1.clone();
        async move { Ok(state.get_stats().await) }
    })
    .query("get_processes", move |_req, _ctx| {
        let state = s2.clone();
        async move { Ok(crate::process::stats(state.system.clone()).await) }
    })
    .query("status", |_req, _ctx| async {
        Ok(json!({ "success": true, "data": { "status": "ok" } }))
    })
}
