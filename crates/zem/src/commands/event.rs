use clap::Subcommand;

use crate::client::GrpcClient;

#[derive(Subcommand, Clone)]
pub enum EventCommand {
    /// Stream server events as NDJSON
    Watch,
}

pub async fn run(command: EventCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match command {
        EventCommand::Watch => {
            let mut stream = client.watch_events().await?;
            while let Some(msg) = stream.message().await? {
                if let Some(event) = msg.event().as_option() {
                    if json {
                        println!("{}", serde_json::json!({
                            "event_type": event.event_type,
                            "payload": event.payload,
                            "timestamp": event.timestamp,
                        }));
                    } else {
                        println!("[{}] {}: {}", event.timestamp, event.event_type, event.payload);
                    }
                }
            }
            Ok(())
        }
    }
}
