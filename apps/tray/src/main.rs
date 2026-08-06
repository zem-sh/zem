mod client;
mod static_server;
mod tray;
mod web;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::fs;
use std::path::{Path, PathBuf};

const DEFAULT_HOST: &str = "127.0.0.1";
const DEFAULT_PORT: u16 = 50051;
const PID_FILE: &str = "server.pid";
const LOG_FILE: &str = "server.log";
const SERVER_INFO_FILE: &str = "server.info";
const TRAY_PID_FILE: &str = "tray.pid";
const TRAY_CONFIG_FILE: &str = "tray.json";
const DATABASE_FILE: &str = "zem.db";

#[derive(Parser)]
#[command(
    name = "zem-tray",
    about = "Zem desktop tray and server client",
    version
)]
struct Args {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Run the tray icon in the foreground.
    Run {
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Show the tray icon.
    Show {
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Hide the tray icon.
    Hide {
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Enable login autostart (macOS).
    Autostart {
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Disable login autostart (macOS).
    NoAutostart {
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Show tray status.
    Status {
        #[arg(long)]
        dir: Option<PathBuf>,
    },
    /// Manage the apps/web server.
    Web {
        /// Directory containing tray state (default: ~/.zem/).
        #[arg(long)]
        dir: Option<PathBuf>,
        #[command(subcommand)]
        command: WebCommand,
    },
    /// Query the configured server through its HTTP API.
    Server {
        /// Directory containing connections.json (default: ~/.zem/).
        #[arg(long)]
        dir: Option<PathBuf>,
        #[command(subcommand)]
        command: ServerCommand,
    },
}

#[derive(Subcommand)]
enum WebCommand {
    /// Start the production server for the built web bundle.
    Start {
        #[arg(long)]
        bundle_dir: Option<PathBuf>,
    },
    /// Stop the production web server.
    Stop,
    /// Show production web server status.
    Status,
    /// Start the production web server if needed and open it in the browser.
    Open {
        #[arg(long)]
        bundle_dir: Option<PathBuf>,
    },
    /// Run the internal Rust static server in the foreground.
    Serve {
        #[arg(long)]
        bundle_dir: Option<PathBuf>,
    },
    /// Start the development Vite server (requires Node/pnpm).
    DevStart {
        #[arg(long)]
        project_dir: Option<PathBuf>,
    },
    /// Stop the development Vite server.
    DevStop,
    /// Show development Vite server status.
    DevStatus,
    /// Start the development Vite server if needed and open it.
    DevOpen {
        #[arg(long)]
        project_dir: Option<PathBuf>,
    },
}

#[derive(Subcommand)]
enum ServerCommand {
    /// Check whether the configured server responds.
    Status {
        #[arg(long, default_value = "local")]
        connection: String,
    },
    /// Open the configured server web app in the default browser.
    Open {
        #[arg(long, default_value = "local")]
        connection: String,
    },
    /// Print the server's admin info response as JSON.
    Info {
        #[arg(long, default_value = "local")]
        connection: String,
    },
}

fn default_data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".zem")
}

fn data_dir(dir: Option<PathBuf>) -> PathBuf {
    dir.unwrap_or_else(default_data_dir)
}

fn server_pid_path(data_dir: &Path) -> PathBuf {
    data_dir.join(PID_FILE)
}

fn server_info_path(data_dir: &Path) -> PathBuf {
    data_dir.join(SERVER_INFO_FILE)
}

fn is_process_running(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

fn read_pid(data_dir: &Path) -> Option<u32> {
    fs::read_to_string(server_pid_path(data_dir))
        .ok()
        .and_then(|value| value.trim().parse().ok())
}

fn read_server_info(data_dir: &Path) -> Option<serde_json::Value> {
    fs::read_to_string(server_info_path(data_dir))
        .ok()
        .and_then(|value| serde_json::from_str(&value).ok())
}

fn main() -> Result<()> {
    let args = Args::parse();
    match args.command {
        Command::Run { dir } => tray::run(&data_dir(dir)),
        Command::Show { dir } => tray::show(&data_dir(dir)),
        Command::Hide { dir } => tray::hide(&data_dir(dir)),
        Command::Autostart { dir } => tray::autostart(&data_dir(dir)),
        Command::NoAutostart { dir } => tray::no_autostart(&data_dir(dir)),
        Command::Status { dir } => tray::status(&data_dir(dir)),
        Command::Web { dir, command } => {
            let data_dir = data_dir(dir);
            match command {
                WebCommand::Start { bundle_dir } => {
                    let status = web::production_start(&data_dir, bundle_dir.as_deref())?;
                    println!(
                        "Production web app is running at {} (PID: {})",
                        status.url, status.pid
                    );
                    Ok(())
                }
                WebCommand::Stop => web::production_stop(&data_dir),
                WebCommand::Status => web::print_production_status(&data_dir),
                WebCommand::Open { bundle_dir } => {
                    let status = web::production_open(&data_dir, bundle_dir.as_deref())?;
                    println!(
                        "Production web app is open at {} (PID: {})",
                        status.url, status.pid
                    );
                    Ok(())
                }
                WebCommand::Serve { bundle_dir } => {
                    let bundle_dir = static_server::resolve_bundle_dir(bundle_dir.as_deref())?;
                    let runtime = tokio::runtime::Builder::new_current_thread()
                        .enable_all()
                        .build()
                        .context("failed to create Tokio runtime")?;
                    runtime.block_on(static_server::serve(bundle_dir))
                }
                WebCommand::DevStart { project_dir } => {
                    let status = web::start(&data_dir, project_dir.as_deref())?;
                    println!(
                        "Development web app is running at {} (PID: {})",
                        status.url, status.pid
                    );
                    Ok(())
                }
                WebCommand::DevStop => web::stop(&data_dir),
                WebCommand::DevStatus => web::print_status(&data_dir),
                WebCommand::DevOpen { project_dir } => {
                    let status = web::open(&data_dir, project_dir.as_deref())?;
                    println!(
                        "Development web app is open at {} (PID: {})",
                        status.url, status.pid
                    );
                    Ok(())
                }
            }
        }
        Command::Server { dir, command } => {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .context("failed to create Tokio runtime")?;
            runtime.block_on(async move {
                match command {
                    ServerCommand::Status { connection } => {
                        let client =
                            client::ServerClient::from_connection(&connection, dir.as_deref())?;
                        let status = client.status().await?;
                        if !status.is_success() {
                            anyhow::bail!("server returned {}", status);
                        }
                        println!("{} {}", status, client.base_url());
                        Ok::<(), anyhow::Error>(())
                    }
                    ServerCommand::Open { connection } => {
                        let client =
                            client::ServerClient::from_connection(&connection, dir.as_deref())?;
                        client.open_web_app().await?;
                        Ok(())
                    }
                    ServerCommand::Info { connection } => {
                        let client =
                            client::ServerClient::from_connection(&connection, dir.as_deref())?;
                        let (status, body) = client.info().await?;
                        if !status.is_success() {
                            anyhow::bail!("server returned {}: {}", status, body);
                        }
                        println!("{}", serde_json::to_string_pretty(&body)?);
                        Ok(())
                    }
                }
            })
        }
    }
}
