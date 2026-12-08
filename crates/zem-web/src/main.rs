//! `zem-web` — serve the Zem web app, plus the host duties it cannot perform
//! itself.
//!
//! Binds loopback by default. `--host` widens it deliberately: a remote browser
//! can then load the app and its pane bundles, but the host surface (config,
//! connections, detection, server control, extension install) and the connected
//! server's API stay loopback-only, so nothing off this machine can change it or
//! act as its owner.
//!
//! The browser talks to this server only:
//!
//! * `--dev-proxy <url>` forwards the app and the pane bundles to a dev server
//!   (Vite) instead of serving the built app;
//! * `--api-proxy <url>` forwards the server's API and sockets (`/api`, `/ws`,
//!   `/api-docs`) to a running `zem` instead of to the server this host is
//!   connected to.
//!
//! With both, the page, its bundles, the host surface and the API are one
//! origin — exactly as they are when this server serves the built app.

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;

use clap::Parser;
use tokio::net::TcpListener;
use zem_web::serve::{router, Proxy, ServeState};
use zem_web::spa::SPA_EMBEDDED;

#[derive(Parser)]
#[command(
    name = "zem-web",
    about = "Serve the Zem web app and this machine's host duties",
    version
)]
struct Args {
    /// Address to bind. Loopback by default; widen it deliberately.
    #[arg(long, default_value = "127.0.0.1")]
    host: IpAddr,

    /// Port to listen on.
    #[arg(long, default_value_t = 50052)]
    port: u16,

    /// Serve the front end from this directory instead of the embedded build.
    #[arg(long)]
    web_root: Option<PathBuf>,

    /// Forward everything this host does not own to a dev server instead of
    /// serving the built app — e.g. `http://127.0.0.1:1420` for Vite. The dev
    /// server also has to serve the pane bundles: it transforms them so a pane
    /// shares the app's React.
    #[arg(long, value_name = "URL", conflicts_with = "web_root")]
    dev_proxy: Option<String>,

    /// Forward the server's API and sockets to a running zem — e.g.
    /// `http://127.0.0.1:50051` — instead of to the server this host is
    /// connected to. Upgrades are tunnelled, so the client's sockets stay on
    /// this origin too.
    #[arg(long, value_name = "URL")]
    api_proxy: Option<String>,
}

/// A pooled client per upstream, so one page load does not open a connection
/// per module.
fn proxy(base: String) -> Proxy {
    Proxy {
        base,
        client: reqwest::Client::new(),
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = Args::parse();

    if args.web_root.is_none() && args.dev_proxy.is_none() && !SPA_EMBEDDED {
        eprintln!(
            "zem-web: this build has no front end embedded — pass --web-root <apps/web/dist> \
             or --dev-proxy <url>"
        );
    }
    if let Some(base) = &args.dev_proxy {
        eprintln!("zem-web: forwarding the app and the pane bundles to {base}");
    }
    if let Some(base) = &args.api_proxy {
        eprintln!("zem-web: forwarding /api, /ws and /api-docs to {base}");
    }
    if !args.host.is_loopback() {
        eprintln!(
            "zem-web: listening beyond loopback — the host surface and the connected server's API \
             stay loopback-only, so a remote browser can use the app but cannot manage this \
             machine or act as its owner"
        );
    }

    let state = Arc::new(ServeState {
        web_root: args.web_root.clone(),
        dev_proxy: args.dev_proxy.clone().map(proxy),
        api_proxy: args.api_proxy.clone().map(proxy),
        ..ServeState::from_env()
    });

    // A machine with a local server should not open the app on a "connect to a
    // server" screen, so the first run connects to it without being asked.
    // Detection blocks, so it runs off the runtime.
    let adopting = state.clone();
    let adopted = tokio::task::spawn_blocking(move || zem_web::serve::adopt_local_server(&adopting))
        .await
        .map_err(|error| error.to_string())
        .and_then(|result| result);
    match adopted {
        Ok(Some(address)) => eprintln!("zem-web: connected to the local server at {address}"),
        Ok(None) => {}
        Err(error) => eprintln!("zem-web: could not connect to the local server: {error}"),
    }

    let addr = SocketAddr::from((args.host, args.port));
    let listener = TcpListener::bind(addr).await.map_err(|error| {
        eprintln!("zem-web: cannot listen on {addr}: {error}");
        error
    })?;

    eprintln!("zem-web listening on http://{addr}");
    axum::serve(
        listener,
        router(state).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
