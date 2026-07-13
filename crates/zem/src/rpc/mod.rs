pub(crate) mod admin;
pub(crate) mod addon;
pub(crate) mod addon_db;
pub mod api_types;
mod context;
mod environment;
mod event;
mod helpers;
mod notification;
mod pane;
mod session;
mod tab;
mod task;
mod user;
mod variable;
mod workspace;
mod ws;

use std::sync::Arc;

use axum::routing::get;
use axum::{Extension, Router};
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::types::Event;

pub use context::AppContext;

pub async fn serve(
    db: Arc<Database>,
    addon_manager: Arc<AddonManager>,
    addr: &str,
    event_tx: broadcast::Sender<Event>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr: std::net::SocketAddr = addr.parse()?;
    let ctx = Arc::new(AppContext {
        db,
        addon_manager,
        event_tx,
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .nest("/api/workspaces", workspace::router())
        .nest("/api/tabs", tab::router())
        .nest("/api/panes", pane::router())
        .nest("/api/sessions", session::router())
        .nest("/api/tasks", task::router())
        .nest("/api/environments", environment::router())
        .nest("/api/variables", variable::router())
        .nest("/api/notifications", notification::router())
        .nest("/api/user", user::router())
        .nest("/api/addons", addon::router())
        .nest("/api/admin", admin::router())
        .nest("/ws", ws::router())
        .route("/api-docs/openapi.json", get(openapi_handler))
        .layer(cors)
        .layer(Extension(ctx));

    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("REST server listening on {}", addr);

    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    tokio::select! {
        result = axum::serve(listener, app) => {
            if let Err(e) = result {
                tracing::error!("Server error: {}", e);
            }
        }
        _ = tokio::signal::ctrl_c() => {
            tracing::info!("Shutting down (SIGINT)...");
        }
        _ = sigterm.recv() => {
            tracing::info!("Shutting down (SIGTERM)...");
        }
    }
    Ok(())
}

pub async fn serve_admin(
    _db: Arc<Database>,
    _socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing::info!("Admin socket (stub - will be migrated to REST later)");
    Ok(())
}

pub async fn serve_addon_db(
    _service_impl: crate::rpc::addon_db::AddonDbServiceImpl,
    _socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing::info!("AddonDb socket (stub - will be migrated to REST later)");
    Ok(())
}

async fn openapi_handler() -> axum::Json<serde_json::Value> {
    let spec = serde_json::json!({
        "openapi": "3.0.3",
        "info": {
            "title": "Zem API",
            "version": "1.0.0",
            "description": "Zem server REST API with WebSocket streaming"
        },
        "servers": [{"url": "/"}],
        "paths": {},
        "components": {"schemas": {}}
    });
    axum::Json(spec)
}
