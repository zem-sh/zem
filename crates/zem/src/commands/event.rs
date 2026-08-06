use anyhow::Context;
use clap::Subcommand;
use colored::Colorize;

use crate::resolver::base_url;

#[derive(Subcommand, Clone)]
pub enum EventCommand {
    /// Watch server events
    Watch,
}

pub async fn run(cmd: EventCommand, json: bool) -> anyhow::Result<()> {
    let _ = json;

    match cmd {
        EventCommand::Watch => {
            let url = base_url("local")?;
            // Convert http URL to ws URL
            let ws_url = url
                .replace("http://", "ws://")
                .replace("https://", "wss://");
            let ws_url = format!("{}/ws/events", ws_url);

            eprintln!("{} Connecting to {}...", "→".cyan().bold(), ws_url.dimmed());
            eprintln!("Press Ctrl+C to stop.\n");

            let (mut socket, _response) = tokio_tungstenite::connect_async(&ws_url)
                .await
                .context("failed to connect to WebSocket")?;

            use futures_util::StreamExt;
            use tokio_tungstenite::tungstenite::Message;

            while let Some(msg) = socket.next().await {
                match msg {
                    Ok(Message::Text(data)) => {
                        // Parse JSON event
                        if let Ok(event) = serde_json::from_str::<serde_json::Value>(&data) {
                            let event_type = event["event_type"].as_str().unwrap_or("unknown");
                            let payload = event["payload"].as_str().unwrap_or("");
                            let timestamp = event["timestamp"].as_i64().unwrap_or(0);

                            if json {
                                println!("{}", serde_json::to_string(&event)?);
                            } else {
                                println!(
                                    "[{}] {} {}",
                                    timestamp.to_string().dimmed(),
                                    event_type.cyan().bold(),
                                    payload
                                );
                            }
                        }
                    }
                    Ok(Message::Close(_)) => {
                        eprintln!("\n{} Connection closed.", "×".red().bold());
                        break;
                    }
                    Err(e) => {
                        eprintln!("{} WebSocket error: {}", "×".red().bold(), e);
                        break;
                    }
                    _ => {}
                }
            }
        }
    }

    Ok(())
}
