pub(crate) mod addon;
pub(crate) mod addon_db;
pub(crate) mod admin;
pub mod api_types;
mod auth;
pub(crate) mod client;
pub(crate) mod collection;
pub(crate) mod context;
mod environment;
pub mod guard;
pub mod helpers;
pub(crate) mod layout;
pub(crate) mod log_layer;
pub mod middleware;
mod notification;
mod pane;
mod preset;
mod session;
mod tab;
mod task;
mod token;
mod user;
mod variable;
pub mod trust;
mod ws;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::http::{header, HeaderValue};
use axum::middleware as axum_middleware;
use axum::routing::get;
use axum::{Extension, Router};
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::set_header::SetResponseHeaderLayer;
use utoipa::OpenApi;

pub use context::AppContext;
pub use trust::{AccessPolicy, Transport};

#[derive(OpenApi)]
#[openapi(
    paths(
        session::list_sessions,
        session::create_session,
        session::get_session,
        session::update_session,
        session::delete_session,
        session::clone_session,
        session::set_focused_tab,
        session::focus_session,
        session::get_focus,
        client::get_client_focus,
        client::set_client_focus,
        task::list_tasks,
        task::add_task,
        task::update_task,
        task::run_task,
        task::list_task_runs,
        task::clear_task_runs,
        task::get_task_run,
        task::remove_task,
        tab::list_tabs,
        tab::create_tab,
        tab::update_tab,
        tab::delete_tab,
        tab::clone_tab,
        tab::set_focused_pane,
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
        layout::move_pane_to_tab,
        layout::resize_pane,
        layout::resize_column,
        layout::drop_pane,
        layout::focus_pane,
        environment::list_environments,
        environment::create_environment,
        environment::delete_environment,
        variable::list_variables,
        variable::resolve_variables,
        variable::render_variables,
        variable::set_variable,
        variable::remove_variable,
        notification::list_notifications,
        notification::push_notification,
        notification::mark_notification_read,
        notification::remove_notification,
        user::get_user_info,
        addon::list_addons,
        addon::reload_addons,
        addon::execute_addon_query,
        addon::execute_addon_mutation,
        addon::update_action,
        addon::get_addon_settings,
        addon::update_addon_settings,
        preset::list_presets,
        preset::save_preset,
        preset::load_preset,
        preset::delete_preset,
        admin::list_users,
        admin::add_user,
        admin::remove_user,
        admin::get_log_level,
        admin::set_log_level,
        admin::list_tokens,
        admin::create_token,
        admin::revoke_token,
        admin::list_pairing_codes,
        admin::create_pairing_code,
        admin::revoke_pairing_code,
        admin::list_tailnet_identities,
        admin::approve_tailnet_login,
        admin::deny_tailnet_login,
        admin::remote_status,
        admin::remote_enable,
        admin::remote_disable,
        auth::server_info,
        auth::pair,
        auth::whoami,
        auth::logout,
    ),
    info(
        title = "Zem API",
        version = "1.0.0",
        description = "Zem server REST API with WebSocket streaming"
    )
)]
struct ApiDoc;

pub async fn serve(
    ctx: Arc<AppContext>,
    addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr: SocketAddr = addr.parse()?;
    // The context is shared with the addon DB service (see start.rs) so addon
    // RPCs like `close_pane` run against the same state as the HTTP API.

    let token_registry = token::TokenRegistry::new();

    let app = Router::new()
        .route("/api/info", get(auth::server_info))
        .nest("/api/session", session::router())
        .nest("/api/client", client::router())
        .nest("/api/tab", tab::router())
        .nest("/api/pane", pane::router())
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
        .nest("/api/auth", auth::router().merge(token::router()))
        .nest("/ws", ws::router())
        .route("/api-docs/openapi.json", get(openapi_handler))
        .layer(axum_middleware::from_fn(middleware::auth_middleware))
        .layer(Extension(token_registry))
        .layer(Extension(ctx.clone()))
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
        // Addon mutations carry base64 file uploads (up to ~25 MB files), so allow
        // larger bodies than the default 1 MB.
        .layer(RequestBodyLimitLayer::new(64 * 1024 * 1024));

    // `ConnectInfo` is what lets the auth layer see the real peer address, which
    // is the only unspoofable signal that a caller is on this machine.
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("REST server listening on {}", addr);

    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    tokio::select! {
        result = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        ) => {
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
