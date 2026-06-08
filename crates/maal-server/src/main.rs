mod db;
mod grpc_service;
mod migration;
mod mise;
mod pty_mux;

use anyhow::Result;
use clap::Parser;
use std::sync::Arc;
use tokio::sync::Mutex;
use tracing_subscriber::EnvFilter;

use maal_common::Server;
use pty_mux::PtyMux;

#[derive(Parser)]
#[command(name = "maal-server", about = "Maal multiplexer server")]
struct Args {
    #[arg(long, default_value = "127.0.0.1")]
    host: String,

    #[arg(long, default_value_t = 50051)]
    port: u16,

    #[arg(long)]
    db_path: Option<String>,

    #[arg(long)]
    remote_db_url: Option<String>,

    #[arg(long)]
    auth_token: Option<String>,
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let args = Args::parse();

    let database = if let Some(url) = &args.remote_db_url {
        db::Database::new_remote(url, args.auth_token.as_deref().unwrap_or("")).await?
    } else {
        let path = args.db_path.as_deref().unwrap_or("maal.db");
        db::Database::new_local(path).await?
    };

    database.migrate().await?;

    let db = Arc::new(Mutex::new(database));
    let pty_mux = Arc::new(Mutex::new(PtyMux::new()));

    // Ensure local server exists
    {
        let db_lock = db.lock().await;
        if db_lock.get_server_by_name("local").await?.is_none() {
            let local_server = Server::new_local();
            db_lock.upsert_server(&local_server).await?;
            tracing::info!("Created default local server");
        }
    }

    let addr = format!("{}:{}", args.host, args.port);
    tracing::info!("Starting maal-server on {}", addr);

    grpc_service::serve(db, pty_mux, &addr)
        .await
        .map_err(|e| anyhow::anyhow!(e))?;

    Ok(())
}
