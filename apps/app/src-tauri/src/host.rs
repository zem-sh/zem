//! The in-process `zem-web` host.
//!
//! The desktop shell keeps no host surface of its own. It binds a loopback
//! socket, hands it to `zem_web::serve`, and loads its webview from there — so
//! the app, the pane bundles, the host duties (config, connections, server
//! control, extension install) and the connected server's API are one origin,
//! exactly as they are for a browser. The shell only keeps what the host
//! cannot do: the tray, the window, and the OS dialogs and clipboard.
//!
//! The port is ephemeral: nothing else has to agree on it, and the webview is
//! told where to go after the socket is bound.
//!
//! `ZEM_WEB_DEV_PROXY` names a dev server — `http://127.0.0.1:1420` for Vite —
//! to forward the app and the pane bundles to instead of serving the embedded
//! build. The dev server also has to serve the pane bundles: it transforms them
//! so a pane shares the app's React. A debug build defaults to it, which is what
//! `devUrl` used to do; an explicit empty value serves the embedded build.

use std::net::{Ipv4Addr, TcpListener};
use std::sync::{Arc, OnceLock};

use zem_web::serve::{Proxy, ServeState};

/// Where `tauri dev` starts Vite (`beforeDevCommand`).
const DEFAULT_DEV_PROXY: &str = "http://127.0.0.1:1420";

/// The running host's state, for the commands that need what the host holds —
/// the pane streams a tunnel rides, above all. The host is in-process, so this
/// is the same state it serves from, not a copy.
static STATE: OnceLock<Arc<ServeState>> = OnceLock::new();

/// The host's state, once it is listening.
pub fn state() -> Option<&'static Arc<ServeState>> {
    STATE.get()
}

/// Start the host and return the address the webview must load.
pub fn start() -> Result<String, String> {
    let dev_proxy = match std::env::var("ZEM_WEB_DEV_PROXY") {
        // Set, even to nothing: the caller chose, so an empty value serves the
        // embedded build from a debug binary.
        Ok(base) => Some(base.trim().to_string()).filter(|base| !base.is_empty()),
        // `tauri dev` runs Vite, so a debug build that was not told otherwise
        // serves the app from it — the current sources, not the embedded build.
        Err(_) if tauri::is_dev() => Some(DEFAULT_DEV_PROXY.to_string()),
        Err(_) => None,
    };

    if dev_proxy.is_none() && !zem_web::spa::SPA_EMBEDDED {
        eprintln!(
            "zem: this build has no front end embedded — build apps/web and rebuild, or set \
             ZEM_WEB_DEV_PROXY to a dev server"
        );
    }
    if let Some(base) = &dev_proxy {
        eprintln!("zem: forwarding the app and the pane bundles to {base}");
    }

    let state = Arc::new(ServeState {
        dev_proxy: dev_proxy.map(Proxy::new),
        ..ServeState::from_env()
    });
    let _ = STATE.set(Arc::clone(&state));

    // A machine with a local server should not open the app on a "connect to a
    // server" screen, so the first run connects to it without being asked.
    // Detection blocks, and this thread has no async runtime to block.
    let adopting = state.clone();
    std::thread::spawn(move || match zem_web::serve::adopt_local_server(&adopting) {
        Ok(Some(address)) => eprintln!("zem: connected to the local server at {address}"),
        Ok(None) => {}
        Err(error) => eprintln!("zem: could not connect to the local server: {error}"),
    });

    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|error| error.to_string())?;
    let address = listener.local_addr().map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn(async move {
        if let Err(error) = zem_web::serve::serve(listener, state).await {
            eprintln!("zem: the host stopped: {error}");
        }
    });

    Ok(format!("http://{address}/"))
}
