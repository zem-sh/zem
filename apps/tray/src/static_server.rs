use anyhow::{Context, Result};
use axum::Router;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use tower_http::services::{ServeDir, ServeFile};

pub const PORT: u16 = 1420;

pub async fn serve(bundle_dir: PathBuf) -> Result<()> {
    validate_bundle(&bundle_dir)?;

    let index = bundle_dir.join("index.html");
    let app = Router::new()
        .fallback_service(ServeDir::new(&bundle_dir).not_found_service(ServeFile::new(index)));
    let address = SocketAddr::from(([127, 0, 0, 1], PORT));
    let listener = tokio::net::TcpListener::bind(address)
        .await
        .with_context(|| format!("failed to bind production web server to {address}"))?;

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("production web server failed")?;
    Ok(())
}

pub fn validate_bundle(bundle_dir: &Path) -> Result<()> {
    if !bundle_dir.is_dir() {
        anyhow::bail!(
            "web bundle directory does not exist: {}",
            bundle_dir.display()
        );
    }
    let index = bundle_dir.join("index.html");
    if !index.is_file() {
        anyhow::bail!("web bundle is missing {}", index.display());
    }
    Ok(())
}

pub fn resolve_bundle_dir(explicit: Option<&Path>) -> Result<PathBuf> {
    if let Some(path) = explicit {
        validate_bundle(path)?;
        return Ok(path.to_path_buf());
    }

    if let Ok(path) = std::env::var("ZEM_WEB_DIST") {
        let path = PathBuf::from(path);
        validate_bundle(&path)?;
        return Ok(path);
    }

    let current_dir = std::env::current_dir().context("failed to determine current directory")?;
    if let Some(path) = find_bundle_from(&current_dir) {
        return Ok(path);
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let adjacent = parent.join("web-dist");
            if adjacent.join("index.html").is_file() {
                return Ok(adjacent);
            }
        }
        for ancestor in exe.ancestors() {
            if let Some(path) = find_bundle_from(ancestor) {
                return Ok(path);
            }
        }
    }

    anyhow::bail!("could not locate apps/web/dist; build the web app first or pass --bundle-dir")
}

fn find_bundle_from(root: &Path) -> Option<PathBuf> {
    let bundle = root.join("apps/web/dist");
    bundle.join("index.html").is_file().then_some(bundle)
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut signal = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler");
        tokio::select! {
            _ = signal.recv() => {},
            _ = tokio::signal::ctrl_c() => {},
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
