//! Minimal pane-free backend add-on.
//!
//! Build it as an executable named `addon`, generate its manifest with
//! `--generate-manifest`, and install the binary plus manifest under
//! `~/.zem/addon/<name>/`.
//!
//! ```sh
//! cargo build --release --example backend_addon
//! mkdir -p ~/.zem/addon/backend
//! cp target/release/examples/backend_addon ~/.zem/addon/backend/addon
//! ./target/release/examples/backend_addon --generate-manifest \
//!   > ~/.zem/addon/backend/manifest.toml
//! ```
//!
//! The example declares no panes. It is callable from any Zem client:
//!
//! ```text
//! POST /api/addon/com.example.backend/queries/ping
//! {"target":{"scope":"server"},"params":"{}"}
//!
//! POST /api/addon/com.example.backend/queries/session_summary
//! {"target":{"scope":"session","session_id":1},"params":"{}"}
//! ```
//!
//! Mutations require write permission; the example's `echo` mutation also
//! demonstrates the same operation shape.

use serde_json::json;
use zem_addon_sdk::{init, Addon, OperationScope};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.example.backend")
        .name("backend")
        .version("0.1.0")
        .description("A minimal pane-free backend add-on")
        .query("ping", OperationScope::Server, |_req, _ctx| async {
            Ok(json!({ "ok": true }))
        })
        .query("session_summary", OperationScope::Session, |req, _ctx| {
            let cwd = req.cwd.to_string();
            let session_id = req.context.session_id;
            let caller = req.context.caller.as_ref().map(|caller| {
                json!({
                    "user_uuid": caller.user_uuid,
                    "role": caller.role,
                })
            });
            async move {
                Ok(json!({
                    "cwd": cwd,
                    "session_id": session_id,
                    "caller": caller,
                }))
            }
        })
        .mutation("echo", OperationScope::Server, |req, _ctx| {
            let payload = req.payload.clone();
            async move { Ok(json!({ "echo": payload })) }
        });

    init(addon).await
}
