use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::reload::Layer as ReloadLayer;
use tracing_subscriber::util::SubscriberInitExt;

use crate::builders::Addon;
use crate::context::AddonContext;
use crate::host_log::HostLogLayer;
use crate::manifest::generate_manifest;
use crate::server::{handle_connection, JsonServer, PaneLifecycle};

/// Initialize and run the addon.
///
/// This is the main entry point for addons. It:
/// 1. Handles `--generate-manifest` flag
/// 2. Sets up tracing (reloadable filter + host log forwarding)
/// 3. Generates the manifest file
/// 4. Builds the JSON server
/// 5. Starts listening for connections
pub async fn init(addon: Addon) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    // Handle --generate-manifest flag
    if std::env::args().any(|a| a == "--generate-manifest") {
        println!("{}", generate_manifest(&addon));
        std::process::exit(0);
    }

    // Setup tracing. The filter reads ADDON_LOG_LEVEL (set by the host) and can
    // be changed at runtime when the host broadcasts `log_level_changed`.
    let filter = tracing_subscriber::EnvFilter::try_new(
        &std::env::var("ADDON_LOG_LEVEL").unwrap_or_else(|_| "info".to_string()),
    )
    .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    let (reload_filter, log_level_handle) = ReloadLayer::new(filter);
    let _ = tracing_subscriber::registry()
        .with(reload_filter)
        .with(tracing_subscriber::fmt::layer())
        .with(HostLogLayer::new())
        .try_init();

    // Terminate if the host daemon dies, so this addon is never orphaned. Must
    // run before any long-lived work (socket bind, manifest write).
    crate::parent_watch::start();

    // Read environment
    let socket_path = std::env::var("ADDON_SOCKET").unwrap_or_else(|_| {
        tracing::warn!("ADDON_SOCKET not set, using default");
        "/tmp/zem-addon.sock".to_string()
    });

    // Generate manifest
    let addon_dir = std::env::var("ADDON_DIR").unwrap_or_else(|_| ".".to_string());
    let manifest_path = std::path::PathBuf::from(&addon_dir).join("manifest.toml");
    let manifest = generate_manifest(&addon);
    if let Some(parent) = manifest_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&manifest_path, &manifest)?;
    tracing::info!("Generated manifest at {}", manifest_path.display());

    // Build context and server
    let ctx = AddonContext::from_env();
    let (server, addon_name) = build_server(addon, ctx, log_level_handle)?;

    // Start listener
    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    tracing::info!("Addon '{}' listening on {}", addon_name, socket_path);

    // Wait for the host's DB socket to be ready before firing startup.
    let db_endpoint = std::env::var("ADDON_DB_ENDPOINT").unwrap_or_default();
    let db_socket = db_endpoint.strip_prefix("unix://").unwrap_or(&db_endpoint);
    if db_socket.is_empty() {
        tracing::warn!("ADDON_DB_ENDPOINT not set, skipping host DB socket wait");
    } else {
        for _ in 0..50 {
            if tokio::fs::metadata(db_socket).await.is_ok() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    }

    // Fire startup event
    {
        let handler = server.app_events.get("startup").cloned();
        if let Some(ref handler) = handler {
            if let Err(e) = handler(&serde_json::Value::Null, &server.ctx).await {
                tracing::warn!("startup event handler failed: {}", e);
            }
        }
    }

    // Accept connections
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                let server = server.clone();
                tokio::spawn(async move {
                    if let Err(e) = handle_connection(stream, server).await {
                        tracing::warn!("Connection error: {}", e);
                    }
                });
            }
            Err(e) => {
                tracing::error!("Accept error: {}", e);
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
        }
    }
}

fn build_server(
    addon: Addon,
    ctx: AddonContext,
    log_level_handle: tracing_subscriber::reload::Handle<
        tracing_subscriber::EnvFilter,
        tracing_subscriber::Registry,
    >,
) -> Result<(Arc<JsonServer>, String), String> {
    let mut queries = HashMap::new();
    let mut mutations = HashMap::new();
    let mut backend_queries = HashMap::new();
    let mut backend_mutations = HashMap::new();
    let mut statuses: HashMap<String, crate::builders::StatusHandler> = HashMap::new();
    let mut input_handlers: HashMap<String, crate::builders::InputHandler> = HashMap::new();
    let mut pane_lifecycle = HashMap::new();
    let mut pane_collections = HashMap::new();
    let mut app_events = HashMap::new();
    let mut layouts = HashMap::new();
    let serve_sessions = Arc::new(crate::serve::ServeSessions::new());

    // Register global status handlers. Statuses are the only global executable
    // surface; pane queries and mutations are registered separately below.
    for status in &addon.statuses {
        if let Some(ref handler) = status.handler {
            let handler = handler.clone();
            statuses.insert(status.id.clone(), handler);
        }
    }

    // Register pane-independent backend operations.
    for operation in &addon.backend_queries {
        backend_queries.insert(
            format!("{}.{}", operation.scope.as_str(), operation.name),
            operation.handler.clone(),
        );
    }
    for operation in &addon.backend_mutations {
        backend_mutations.insert(
            format!("{}.{}", operation.scope.as_str(), operation.name),
            operation.handler.clone(),
        );
    }

    // Register app event handlers
    for event in &addon.app_events {
        app_events.insert(event.event_type.clone(), event.handler.clone());
    }

    for layout in addon.layouts {
        layouts.insert(layout.name.clone(), layout);
    }

    // Register on_startup handler
    if let Some(startup_handler) = addon.on_startup {
        app_events.insert("startup".to_string(), startup_handler);
    }

    // Register pane queries, mutations, and lifecycle
    for pane in &addon.panes {
        for operation in &pane.queries {
            queries.insert(
                format!("{}.{}", pane.name, operation.name),
                operation.handler.clone(),
            );
        }
        for operation in &pane.mutations {
            mutations.insert(
                format!("{}.{}", pane.name, operation.name),
                operation.handler.clone(),
            );
        }
        if let Some(ref collection) = pane.collection {
            pane_collections.insert(pane.name.clone(), collection.clone());
        }

        let lifecycle = match &pane.serve_handler {
            // A pane that serves a local origin owns its stream: the requests
            // the client makes on that origin arrive as pane input, and the
            // answers leave as pane output.
            Some(handler) => {
                if pane.input_handler.is_some() || pane.subscribe_output.is_some() {
                    return Err(format!(
                        "pane '{}' serves a local origin, so it cannot also register on_input or subscribe_output",
                        pane.name
                    ));
                }

                let sessions = Arc::clone(&serve_sessions);
                let handler = Arc::clone(handler);
                input_handlers.insert(
                    pane.name.clone(),
                    Arc::new(move |req, ctx| {
                        let sessions = Arc::clone(&sessions);
                        let handler = Arc::clone(&handler);
                        let pane_id = req.pane_id;
                        let raw = req.raw.to_vec();
                        let ctx = ctx.clone();
                        Box::pin(async move {
                            let Some(pane_id) = pane_id else {
                                return Err(zem_addon_protocol::AddonError::invalid_payload(
                                    "pane_id is required for input",
                                ));
                            };
                            sessions.input(pane_id, &raw, &handler, &ctx).await;
                            Ok(())
                        })
                            as crate::builders::BoxFuture<
                                Result<(), zem_addon_protocol::AddonError>,
                            >
                    }),
                );

                let on_create = pane.on_create.clone();
                let create_sessions = Arc::clone(&serve_sessions);
                let on_destroy = pane.on_destroy.clone();
                let destroy_sessions = Arc::clone(&serve_sessions);
                let subscribe_sessions = Arc::clone(&serve_sessions);

                PaneLifecycle {
                    on_create: Some(Arc::new(move |pane_id, cwd, extra, ctx| {
                        let sessions = Arc::clone(&create_sessions);
                        let on_create = on_create.clone();
                        let cwd = cwd.to_string();
                        let extra = extra.clone();
                        let ctx = ctx.clone();
                        Box::pin(async move {
                            // The host subscribes to this pane's output as soon
                            // as `on_create` returns, so the session has to
                            // exist by then.
                            sessions.create(pane_id);
                            match on_create {
                                Some(handler) => handler(pane_id, &cwd, &extra, &ctx).await,
                                None => Ok(()),
                            }
                        })
                    })),
                    on_destroy: Some(Arc::new(move |pane_id, reason, ctx| {
                        let sessions = Arc::clone(&destroy_sessions);
                        let on_destroy = on_destroy.clone();
                        let reason = reason.to_string();
                        let ctx = ctx.clone();
                        Box::pin(async move {
                            let outcome = match on_destroy {
                                Some(handler) => handler(pane_id, &reason, &ctx).await,
                                None => Ok(()),
                            };
                            sessions.remove(pane_id);
                            outcome
                        })
                    })),
                    on_resize: pane.on_resize.clone(),
                    subscribe_output: Some(Arc::new(move |pane_id, _ctx| {
                        let sessions = Arc::clone(&subscribe_sessions);
                        Box::pin(async move {
                            sessions.subscribe(pane_id).ok_or_else(|| {
                                zem_addon_protocol::AddonError::internal(format!(
                                    "no origin session for pane {pane_id}"
                                ))
                            })
                        })
                    })),
                }
            }
            None => {
                if let Some(handler) = &pane.input_handler {
                    input_handlers.insert(pane.name.clone(), handler.clone());
                }
                PaneLifecycle {
                    on_create: pane.on_create.clone(),
                    on_destroy: pane.on_destroy.clone(),
                    on_resize: pane.on_resize.clone(),
                    subscribe_output: pane.subscribe_output.clone(),
                }
            }
        };
        pane_lifecycle.insert(pane.name.clone(), lifecycle);
    }

    let server = Arc::new(JsonServer {
        queries,
        mutations,
        backend_queries,
        backend_mutations,
        statuses,
        input_handlers,
        pane_lifecycle,
        pane_collections,
        app_events,
        layouts,
        ctx,
        panes: Arc::new(Mutex::new(HashMap::new())),
        log_level_handle,
    });

    Ok((server, addon.name))
}

#[cfg(test)]
mod backend_only_tests {
    use super::*;
    use crate::builders::OperationScope;
    use base64::Engine;
    use zem_addon_protocol::ExecutionContext;
    use zem_addon_protocol::JsonMessage;

    #[tokio::test]
    async fn backend_only_addon_generates_manifest_and_runs_without_panes() {
        let addon = Addon::new()
            .id("com.example.backend")
            .name("backend")
            .version("1.0.0")
            .query("ping", OperationScope::Server, |_req, _ctx| async {
                Ok(serde_json::json!({ "pong": true }))
            });
        let manifest = generate_manifest(&addon);
        assert!(manifest.contains("[[query]]\nname = \"ping\"\nscope = \"server\""));
        assert!(!manifest.contains("[[pane]]"));

        let (_layer, handle) =
            tracing_subscriber::reload::Layer::new(tracing_subscriber::EnvFilter::new("info"));
        let ctx = AddonContext::new("/nonexistent-backend-init-test.sock", "backend");
        let (server, name) = build_server(addon, ctx, handle).expect("backend addon builds");
        assert_eq!(name, "backend");

        let response = server
            .handle_message(JsonMessage::request(
                1,
                "execute_backend_operation",
                serde_json::json!({
                    "operation": "ping",
                    "kind": "query",
                    "scope": "server",
                    "cwd": "",
                    "payload": base64::engine::general_purpose::STANDARD.encode(b"{}"),
                    "context": ExecutionContext {
                        caller: None,
                        session_id: None,
                    },
                }),
            ))
            .await;
        assert!(
            response.error.is_none(),
            "unexpected error: {:?}",
            response.error
        );
        let payload = response
            .result
            .as_ref()
            .and_then(|result| result.get("payload"))
            .and_then(|payload| payload.as_str())
            .expect("payload");
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload)
            .expect("base64 payload");
        let value: serde_json::Value = serde_json::from_slice(&bytes).expect("json payload");
        assert_eq!(value["pong"], true);
    }
}
