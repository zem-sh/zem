pub(crate) mod addon;
pub(crate) mod addon_db;
pub(crate) mod admin;
pub mod api_types;
pub(crate) mod collection;
pub(crate) mod context;
mod environment;
pub mod guard;
pub mod helpers;
mod layout;
pub(crate) mod log_layer;
pub mod middleware;
mod notification;
mod pane;
mod preset;
mod project;
mod tab;
mod task;
mod token;
mod user;
mod variable;
mod workspace;
mod ws;

use std::sync::Arc;

use axum::http::{header, HeaderValue};
use axum::middleware as axum_middleware;
use axum::routing::get;
use axum::{Extension, Router};
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::set_header::SetResponseHeaderLayer;
use utoipa::OpenApi;

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::registry::Registry;
use crate::task_runner::TaskRunner;
use crate::types::Event;

use context::MAX_CONCURRENT_TASKS;

pub use context::AppContext;

#[derive(OpenApi)]
#[openapi(
    paths(
        project::list_projects,
        project::create_project,
        project::get_project,
        project::update_project,
        project::delete_project,
        project::clone_project,
        task::list_tasks,
        task::add_task,
        task::run_task,
        task::list_task_runs,
        task::get_task_run,
        tab::list_tabs,
        tab::create_tab,
        tab::update_tab,
        tab::delete_tab,
        tab::clone_tab,
        pane::list_panes,
        pane::get_pane,
        pane::update_pane,
        pane::delete_pane,
        pane::clone_pane,
        layout::get_layout,
        layout::create_pane,
        layout::split_pane,
        layout::close_pane,
        layout::move_pane,
        layout::resize_pane,
        layout::resize_column,
        layout::drop_pane,
        layout::focus_pane,
        environment::list_environments,
        environment::create_environment,
        environment::delete_environment,
        variable::list_variables,
        variable::resolve_variables,
        variable::set_variable,
        variable::remove_variable,
        notification::list_notifications,
        notification::push_notification,
        notification::mark_notification_read,
        notification::remove_notification,
        user::get_user_info,
        user::set_focus,
        addon::list_addons,
        addon::execute_addon_query,
        addon::execute_addon_mutation,
        addon::update_action,
        addon::get_addon_settings,
        addon::update_addon_settings,
        preset::list_presets,
        preset::save_preset,
        preset::load_preset,
        preset::delete_preset,
        workspace::clone_workspace,
        admin::list_users,
        admin::add_user,
        admin::remove_user,
        admin::get_log_level,
        admin::set_log_level,
    ),
    info(
        title = "Zem API",
        version = "1.0.0",
        description = "Zem server REST API with WebSocket streaming"
    )
)]
struct ApiDoc;

pub async fn serve(
    db: Arc<Database>,
    addon_manager: Arc<AddonManager>,
    registry: Arc<Registry>,
    addr: &str,
    _data_dir: &std::path::Path,
    event_tx: broadcast::Sender<Event>,
    log_tx: broadcast::Sender<context::LogRecord>,
    log_buffer: context::LogBuffer,
    log_level_handle: context::ReloadHandle,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr: std::net::SocketAddr = addr.parse()?;
    let ctx = Arc::new(AppContext {
        db,
        addon_manager: addon_manager.clone(),
        registry,
        task_runner: Arc::new(TaskRunner::new()),
        event_tx: event_tx.clone(),
        log_tx,
        log_buffer,
        log_level_handle,
        task_semaphore: Arc::new(tokio::sync::Semaphore::new(MAX_CONCURRENT_TASKS)),
        presence: context::PresenceRegistry::new(),
        file_watcher: crate::file_watcher::FileWatcher::new(event_tx, addon_manager),
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let token_registry = token::TokenRegistry::new();

    let app = Router::new()
        .nest("/api/project", project::router())
        .nest("/api/tab", tab::router())
        .nest("/api/pane", pane::router())
        .nest("/api/workspace", workspace::router(ctx.clone()))
        .nest("/api/task", task::router())
        .nest("/api/environment", environment::router())
        .nest("/api/variable", variable::router())
        .nest("/api/notification", notification::router())
        .nest("/api/user", user::router())
        .nest("/api/addon", addon::router())
        .nest("/api/collection", collection::router())
        .nest("/api/preset", preset::router())
        .nest("/api/layout", layout::router())
        .nest("/api/admin", admin::router())
        .nest("/api/auth", token::router())
        .nest("/ws", ws::router())
        .route("/api-docs/openapi.json", get(openapi_handler))
        .layer(axum_middleware::from_fn(middleware::auth_middleware))
        .layer(Extension(token_registry))
        .layer(Extension(ctx))
        .layer(SetResponseHeaderLayer::overriding(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("default-src 'self'"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::REFERRER_POLICY,
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ))
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(cors);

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

async fn openapi_handler() -> axum::Json<serde_json::Value> {
    let spec = ApiDoc::openapi();
    match serde_json::to_value(spec) {
        Ok(val) => axum::Json(val),
        Err(_) => axum::Json(serde_json::json!({"error": "failed to generate OpenAPI spec"})),
    }
}
