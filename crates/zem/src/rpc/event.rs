// Event streaming is handled via WebSocket in ws.rs
// This module exists for router registration compatibility

use axum::Router;

#[allow(dead_code)]
pub fn router() -> Router<()> {
    Router::new()
}
