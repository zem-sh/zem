use anyhow::{Context, Result};
use colored::Colorize;

use crate::zem::admin::{AdminServiceClient, AddUserRequest, ListUsersRequest, RemoveUserRequest};
use crate::addon_manager::UnixTransport;
use crate::table::DockerTable;

use super::{get_admin_socket_path, get_data_dir, ServerUserCommand};

pub(crate) async fn handle_user_command(cmd: &ServerUserCommand, json: bool) -> Result<()> {
    let data_dir = get_data_dir(None);
    let socket_path = get_admin_socket_path(&data_dir);
    if !socket_path.exists() {
        anyhow::bail!("Server is not running. Start it first with: zem server start");
    }

    let transport = UnixTransport::new(socket_path.to_str().unwrap_or_default().to_string());
    let config = connectrpc::client::ClientConfig::new("http://localhost".parse().unwrap());
    let client = AdminServiceClient::new(transport, config);

    match cmd {
        ServerUserCommand::Add { username } => {
            let resp = client
                .add_user(AddUserRequest {
                    username: username.clone(),
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                })
                .await
                .context("failed to add user")?;
            let view = resp.view();
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": view.uuid,
                    "username": view.username,
                }))?);
                return Ok(());
            }
            println!("{} Created user: {} ({})", "✓".green().bold(), view.username.cyan(), view.uuid.dimmed());
        }
        ServerUserCommand::Rm { user: identifier } => {
            let resp = client
                .remove_user(RemoveUserRequest {
                    identifier: identifier.clone(),
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                })
                .await
                .context("failed to remove user")?;
            let view = resp.view();
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": view.uuid,
                    "username": view.username,
                }))?);
                return Ok(());
            }
            println!("{} Removed user: {} ({})", "✓".green().bold(), view.username.cyan(), view.uuid.dimmed());
        }
        ServerUserCommand::Ls => {
            let resp = client
                .list_users(ListUsersRequest {
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                })
                .await
                .context("failed to list users")?;
            let view = resp.view();
            if json {
                let items: Vec<_> = view.users.iter().map(|u| {
                    serde_json::json!({
                        "uuid": u.uuid,
                        "username": u.username,
                    })
                }).collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }
            if view.users.is_empty() {
                println!("{}", "No users configured.".dimmed());
            } else {
                let mut table = DockerTable::new(vec!["Username", "UUID"]);
                for user in &view.users {
                    table.add_row(vec![user.username.to_string(), user.uuid.to_string()]);
                }
                table.print();
            }
        }
    }

    Ok(())
}
