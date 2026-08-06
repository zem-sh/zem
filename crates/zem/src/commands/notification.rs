use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum NotificationCommand {
    /// List notifications
    Ls,
    /// Push a notification
    Push {
        title: String,
        body: String,
        #[arg(short, long, default_value = "info")]
        level: String,
        #[arg(long)]
        silent: bool,
        #[arg(long)]
        for_user: Option<Vec<String>>,
        #[arg(long)]
        action: Option<String>,
    },
    /// Mark notification as read
    Read { id: i32 },
    /// Remove a notification
    Rm { id: i32 },
}

pub async fn run(cmd: NotificationCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        NotificationCommand::Ls => {
            let resp = client
                .get(format!("{}/api/notification", url))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"]
                .as_array()
                .cloned()
                .unwrap_or_default();

            if json {
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if items.is_empty() {
                println!("{}", "No notifications.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "TITLE", "LEVEL", "READ"]);
            for n in &items {
                table.add_row(vec![
                    n["id"].to_string(),
                    n["title"].as_str().unwrap_or("").to_string(),
                    n["level"].as_str().unwrap_or("").to_string(),
                    if n["read"].as_bool().unwrap_or(false) {
                        "✓"
                    } else {
                        " "
                    }
                    .to_string(),
                ]);
            }
            table.print();
        }

        NotificationCommand::Push {
            title,
            body,
            level,
            silent,
            for_user,
            action,
        } => {
            let resp = client.post(format!("{}/api/notification", url))
                .json(&serde_json::json!({ "title": title, "body": body, "level": level, "source": "cli", "silent": silent, "for_user": for_user, "action": action }))
                .send().await?;
            let resp_body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&resp_body["data"])?);
                return Ok(());
            }

            println!("{} Notification pushed", "✓".green().bold());
        }

        NotificationCommand::Read { id } => {
            client
                .put(format!("{}/api/notification/{}/read", url, id))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Notification marked as read", "✓".green().bold());
        }

        NotificationCommand::Rm { id } => {
            client
                .delete(format!("{}/api/notification/{}", url, id))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Notification removed", "✓".green().bold());
        }
    }

    Ok(())
}
