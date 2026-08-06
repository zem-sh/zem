use anyhow::{Context, Result};
use colored::Colorize;

use crate::constant::paths::DATABASE_FILE;
use crate::db::open_database;
use crate::table::DockerTable;
use crate::types::UserRole;

use super::{get_data_dir, ServerUserCommand};

pub(crate) async fn handle_user_command(cmd: &ServerUserCommand, json: bool) -> Result<()> {
    let data_dir = get_data_dir(None);
    let db_path = data_dir.join(DATABASE_FILE);
    let db = open_database(&db_path)
        .await
        .context("failed to open database. Is the server initialized?")?;

    match cmd {
        ServerUserCommand::Ls => {
            let users = db.list_users().await.context("failed to list users")?;
            if json {
                let items: Vec<_> = users
                    .iter()
                    .map(|u| {
                        serde_json::json!({
                            "uuid": u.uuid,
                            "username": u.username,
                            "role": u.role.as_str(),
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if users.is_empty() {
                println!("{}", "No users configured.".dimmed());
            } else {
                let mut table = DockerTable::new(vec!["Username", "UUID", "Role"]);
                for user in &users {
                    table.add_row(vec![
                        user.username.clone(),
                        user.uuid.clone(),
                        user.role.as_str().to_string(),
                    ]);
                }
                table.print();
            }
        }
        ServerUserCommand::Add { username, role } => {
            let user_role = UserRole::parse(role).ok_or_else(|| {
                anyhow::anyhow!(
                    "invalid role: {} (expected admin, user, or read_only)",
                    role
                )
            })?;
            let user = db
                .add_user(username, user_role)
                .await
                .context("failed to add user")?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "uuid": user.uuid,
                        "username": user.username,
                        "role": user.role.as_str(),
                    }))?
                );
                return Ok(());
            }
            println!(
                "{} Created user: {} ({}) [{}]",
                "✓".green().bold(),
                user.username.cyan(),
                user.uuid.dimmed(),
                user.role.as_str()
            );
        }
        ServerUserCommand::Rm { user: identifier } => {
            let user = if identifier.contains('-') {
                db.remove_user(identifier).await
            } else {
                db.remove_user_by_username(identifier).await
            }
            .context("failed to remove user")?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({
                        "uuid": user.uuid,
                        "username": user.username,
                        "role": user.role.as_str(),
                    }))?
                );
                return Ok(());
            }
            println!(
                "{} Removed user: {} ({})",
                "✓".green().bold(),
                user.username.cyan(),
                user.uuid.dimmed()
            );
        }
    }

    Ok(())
}
