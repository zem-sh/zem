use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum NotificationCommand {
    /// List notifications
    Ls {
        /// Filter by scope: global, workspace, pane
        #[arg(long)]
        scope: Option<String>,

        /// Filter by workspace or pane UUID
        #[arg(long)]
        uuid: Option<String>,

        /// Only show unread notifications
        #[arg(long)]
        unread: bool,
    },

    /// Push a new notification
    Push {
        /// Notification title
        #[arg(long)]
        title: String,

        /// Notification body
        #[arg(long)]
        body: String,

        /// Notification level: info, warning, error
        #[arg(long, default_value = "info")]
        level: String,

        /// Source identifier (e.g., addon name, system)
        #[arg(long, default_value = "user")]
        source: String,

        /// Scope type: global, workspace, pane
        #[arg(long, default_value = "global")]
        scope: String,

        /// Scope UUID (required for workspace/pane scope)
        #[arg(long)]
        uuid: Option<String>,
    },

    /// Read a notification
    Read {
        /// Notification ID
        id: String,
    },

    /// Mark a notification as read
    MarkRead {
        /// Notification ID
        id: String,
    },

    /// Remove a notification
    Remove {
        /// Notification ID
        id: String,
    },
}

pub async fn run(cmd: NotificationCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        NotificationCommand::Ls { scope, uuid, unread } => {
            let notifications = client
                .list_notifications(
                    scope.as_deref(),
                    uuid.as_deref(),
                    if unread { Some(true) } else { None },
                )
                .await?;

            if json {
                let items: Vec<serde_json::Value> = notifications
                    .iter()
                    .map(|n| serde_json::json!({
                        "id": n.id,
                        "title": n.title,
                        "body": n.body,
                        "level": n.level,
                        "source": n.source,
                        "scope_type": n.scope_type,
                        "scope_uuid": n.scope_uuid,
                        "read": n.read,
                        "created_at": n.created_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if notifications.is_empty() {
                println!("{}", "No notifications.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "TITLE", "LEVEL", "SCOPE", "READ", "TIME"]);
                for n in &notifications {
                    let level = match n.level.as_str() {
                        "error" => "error".red().to_string(),
                        "warning" => "warning".yellow().to_string(),
                        _ => "info".green().to_string(),
                    };
                    let scope = if n.scope_uuid.is_some() {
                        format!("{}:{}", n.scope_type, &n.scope_uuid.as_deref().unwrap_or_default()[..8])
                    } else {
                        n.scope_type.clone()
                    };
                    let time = chrono::DateTime::from_timestamp(n.created_at, 0)
                        .map(|dt| dt.format("%Y-%m-%d %H:%M").to_string())
                        .unwrap_or_default();
                    table.add_row(vec![
                        n.id[..8].to_string(),
                        if n.title.len() > 30 {
                            format!("{}...", &n.title[..27])
                        } else {
                            n.title.clone()
                        },
                        level,
                        scope,
                        if n.read { "yes".dimmed().to_string() } else { "no".bold().to_string() },
                        time,
                    ]);
                }
                table.print();
        }

        NotificationCommand::Push { title, body, level, source, scope, uuid } => {
            let notification = client
                .push_notification(&title, &body, &level, &source, &scope, uuid.as_deref())
                .await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": notification.id,
                    "title": notification.title,
                    "body": notification.body,
                    "level": notification.level,
                    "scope_type": notification.scope_type,
                    "scope_uuid": notification.scope_uuid,
                }))?);
                return Ok(());
            }

            println!(
                "{} Notification pushed (id: {})",
                "✓".green().bold(),
                notification.id.dimmed()
            );
        }

        NotificationCommand::Read { id } => {
            // Try full ID or prefix match
            let notification = client.read_notification(&id).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": notification.id,
                    "title": notification.title,
                    "body": notification.body,
                    "level": notification.level,
                    "source": notification.source,
                    "scope_type": notification.scope_type,
                    "scope_uuid": notification.scope_uuid,
                    "read": notification.read,
                    "created_at": notification.created_at,
                }))?);
                return Ok(());
            }

            println!("{}: {}", "Title".bold(), notification.title);
            println!("{}: {}", "Level".bold(), notification.level);
            println!("{}: {}", "Source".bold(), notification.source);
            println!("{}: {}:{}", "Scope".bold(), notification.scope_type,
                notification.scope_uuid.map(|u| format!(":{}", u)).unwrap_or_default());
            println!("{}: {}", "Read".bold(), notification.read);
            println!("{}: {}", "Body".bold(), notification.body);
        }

        NotificationCommand::MarkRead { id } => {
            client.mark_notification_read(&id).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Notification marked as read", "✓".green().bold());
        }

        NotificationCommand::Remove { id } => {
            client.remove_notification(&id).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Notification removed", "✓".green().bold());
        }
    }

    Ok(())
}
