//! `zem-web` — serve the Zem web app, plus the host duties it cannot perform
//! itself.
//!
//! Binds loopback by default. `--host` widens it deliberately: a remote browser
//! can then load the app and its pane bundles, but the host surface (config,
//! connections, detection, server control, extension install) stays
//! loopback-only, so nothing off this machine can change it.

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;

use clap::Parser;
use tokio::net::TcpListener;
use zem_web::serve::{router, ServeState};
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
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = Args::parse();

    if args.web_root.is_none() && !SPA_EMBEDDED {
        eprintln!(
            "zem-web: this build has no front end embedded — pass --web-root <apps/web/dist>"
        );
    }
    if !args.host.is_loopback() {
        eprintln!(
            "zem-web: listening beyond loopback — the host surface stays loopback-only, so a \
             remote browser can use the app but cannot manage this machine"
        );
    }

    let state = ServeState {
        web_root: args.web_root.clone(),
        ..ServeState::from_env()
    };

    let addr = SocketAddr::from((args.host, args.port));
    let listener = TcpListener::bind(addr).await.map_err(|error| {
        eprintln!("zem-web: cannot listen on {addr}: {error}");
        error
    })?;

    eprintln!("zem-web listening on http://{addr}");
    axum::serve(
        listener,
        router(Arc::new(state)).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
