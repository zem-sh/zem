use std::collections::HashMap;
use std::sync::{Arc, Mutex as StdMutex};
use tokio::sync::Mutex;

use crate::builders::Addon;
use crate::server::PaneLifecycle;
use crate::context::AddonContext;
use crate::manifest::generate_manifest;
use crate::server::{handle_connection, JsonServer};

/// Initialize and run the addon.
///
/// This is the main entry point for addons. It:
/// 1. Handles `--generate-manifest` flag
/// 2. Sets up tracing
/// 3. Reads environment variables
/// 4. Generates the manifest file
/// 5. Builds the JSON server
/// 6. Starts listening for connections
pub async fn init(addon: Addon) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    // Handle --generate-manifest flag
    if std::env::args().any(|a| a == "--generate-manifest") {
        println!("{}", generate_manifest(&addon));
        std::process::exit(0);
    }

    // Setup tracing
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"))
        )
        .init();

    // Read environment
    let socket_path = std::env::var("ADDON_SOCKET").expect("ADDON_SOCKET not set");
    let db_endpoint = std::env::var("ADDON_DB_ENDPOINT").unwrap_or_default();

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
    let ctx = AddonContext::new(&db_endpoint, 0, &addon.id);
    let (server, addon_name) = build_server(addon, ctx);

    // Start listener first so server can connect
    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    tracing::info!("Addon '{}' listening on {}", addon_name, socket_path);

    // Wait for addon_db socket to be ready before firing startup
    let db_socket = std::env::temp_dir().join("zem-internal.sock");
    for _ in 0..50 {
        if tokio::fs::metadata(&db_socket).await.is_ok() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }

    // Fire startup event to populate initial status
    {
        let ctx_clone = server.ctx.clone();
        let handler = server.app_events.get("startup").cloned();
        if let Some(ref handler) = handler {
            let mut ctx = ctx_clone.lock().await;
            if let Err(e) = handler(serde_json::Value::Null, &mut ctx).await {
                tracing::warn!("startup event handler failed: {}", e);
            }
        }
    }

    // Start listener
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

fn build_server(addon: Addon, ctx: AddonContext) -> (Arc<JsonServer>, String) {
    let mut commands = HashMap::new();
    let mut pane_lifecycle = HashMap::new();
    let mut pane_collections = HashMap::new();
    let mut app_events = HashMap::new();

    // Register global commands
    for cmd in &addon.global_commands {
        commands.insert(cmd.name.clone(), cmd.handler.clone());
    }

    // Register action handlers
    for action in &addon.actions {
        if let Some(ref handler) = action.handler {
            commands.insert(action.id.clone(), handler.clone());
        }
    }

    // Register app event handlers
    for event in &addon.app_events {
        app_events.insert(event.event_type.clone(), event.handler.clone());
    }

    // Register on_startup handler
    if let Some(startup_handler) = addon.on_startup {
        app_events.insert("startup".to_string(), startup_handler);
    }

    // Register pane commands and lifecycle
    for pane in &addon.panes {
        for cmd in &pane.commands {
            commands.insert(format!("{}.{}", pane.name, cmd.name), cmd.handler.clone());
        }
        if let Some(ref collection) = pane.collection {
            pane_collections.insert(pane.name.clone(), collection.clone());
        }
        pane_lifecycle.insert(pane.name.clone(), PaneLifecycle {
            on_create: pane.on_create.clone(),
            on_destroy: pane.on_destroy.clone(),
            on_attach: pane.on_attach.clone(),
            on_resize: pane.on_resize.clone(),
            subscribe_output: pane.subscribe_output.clone(),
        });
    }

    let server = Arc::new(JsonServer {
        commands,
        pane_lifecycle,
        pane_collections,
        app_events,
        ctx: Arc::new(Mutex::new(ctx)),
        panes: Arc::new(StdMutex::new(HashMap::new())),
    });

    (server, addon.name)
}
