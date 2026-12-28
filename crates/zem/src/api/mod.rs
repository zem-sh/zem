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
pub(crate) mod pane_serve;
mod preset;
mod session;
mod tab;
mod task;
mod token;
pub mod trust;
mod user;
mod variable;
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
        task::cancel_task,
        task::list_task_runs,
        task::clear_task_runs,
        task::get_task_run,
        task::get_task_output,
        task::remove_task,
        tab::list_tabs,
        tab::create_tab,
        tab::update_tab,
        tab::delete_tab,
        tab::clone_tab,
        tab::set_focused_pane,
        pane::list_panes,
        pane::get_pane,
        pane::serve_origin,
        pane::close_serve_origin,
        pane::update_pane,
        pane::delete_pane,
        pane::clone_pane,
        pane::get_pane_extra,
        pane::get_pane_status,
        pane::get_pane_collections,
        pane::update_pane_collections,
        layout::list_engines,
        layout::get_layout,
        layout::create_pane,
        layout::close_pane,
        layout::close_panes,
        layout::set_minimized,
        layout::set_minimized_panes,
        layout::run_command,
        layout::move_pane_to_tab,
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
        notification::mark_all_notifications_read,
        notification::remove_notification,
        user::get_user_info,
        addon::list_addons,
        addon::reload_addons,
        addon::install_addon,
        addon::get_addon,
        addon::uninstall_addon,
        addon::update_addon,
        addon::get_addon_manifest,
        addon::get_addon_statuses,
        addon::get_addon_status,
        addon::execute_addon_status,
        addon::get_all_statuses,
        addon::get_global_positions,
        addon::update_global_positions,
        addon::get_effective_positions,
        addon::execute_addon_query,
        addon::execute_addon_mutation,
        addon::update_status,
        addon::get_addon_settings,
        addon::update_addon_settings,
        preset::list_presets,
        preset::create_preset,
        preset::save_preset,
        preset::load_preset,
        preset::delete_preset,
        admin::list_users,
        admin::add_user,
        admin::remove_user,
        admin::get_log_level,
        admin::set_log_level,
        admin::get_default_layout,
        admin::set_default_layout,
        admin::get_server_info,
        admin::get_base_directory,
        admin::set_base_directory,
        admin::get_database_info,
        admin::export_database,
        admin::cleanup_database,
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
        collection::list_collections,
        collection::create_collection,
        collection::update_collection,
        collection::delete_collection,
        collection::get_rules,
        collection::update_rules,
        auth::server_info,
        auth::pair,
        auth::whoami,
        auth::logout,
        token::generate_ws_token,
    ),
    info(
        title = "Zem API",
        version = "1.0.0",
        description = "Zem server REST API with WebSocket streaming"
    )
)]
struct ApiDoc;

pub(crate) async fn serve(
    ctx: Arc<AppContext>,
    addr: &str,
    pane_serve: Arc<pane_serve::PaneServe>,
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
        .layer(Extension(pane_serve.clone()))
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
    pane_serve.close_all().await;
    Ok(())
}

async fn openapi_handler() -> axum::Json<serde_json::Value> {
    let spec = ApiDoc::openapi();
    match serde_json::to_value(spec) {
        Ok(val) => axum::Json(val),
        Err(_) => axum::Json(serde_json::json!({"error": "failed to generate OpenAPI spec"})),
    }
}

#[cfg(test)]
mod tests {
    use super::ApiDoc;
    use utoipa::OpenApi;

    /// The reference in `apps/docs` is generated from this document, so every
    /// route group has to be wired into `ApiDoc` — a handler can be annotated
    /// and still be absent here, and nothing else would notice.
    /// Write the document to `ZEM_OPENAPI_OUT` for the docs build.
    ///
    /// `cargo test -p zem --lib write_openapi_snapshot -- --ignored` regenerates
    /// the reference without starting a server:
    /// `ZEM_OPENAPI_OUT=apps/docs/openapi.json cargo test ...`
    #[test]
    #[ignore]
    fn write_openapi_snapshot() {
        let path =
            std::env::var("ZEM_OPENAPI_OUT").expect("set ZEM_OPENAPI_OUT to the output path");
        std::fs::write(path, ApiDoc::openapi().to_pretty_json().unwrap()).unwrap();
    }

    #[test]
    fn openapi_documents_every_route_group() {
        let doc = ApiDoc::openapi();
        let paths = &doc.paths.paths;

        for expected in [
            "/api/collection",
            "/api/collection/{id}/rules",
            "/api/addon/install",
            "/api/addon/statuses/positions/effective",
            "/api/admin/server-info",
            "/api/admin/default-layout",
            "/api/admin/database/cleanup",
            "/api/auth/ws-token",
            "/api/pane/{id}/collections",
            "/api/pane/{id}/serve-origin",
            "/api/task/{name}/output",
            "/api/preset",
            "/api/notification/read-all",
        ] {
            assert!(
                paths.contains_key(expected),
                "{expected} is missing from the generated OpenAPI document"
            );
        }
    }
}
