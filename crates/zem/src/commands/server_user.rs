use anyhow::{Context, Result};
use hyper_util::rt::TokioIo;
use tonic::transport::Channel;

use crate::proto::admin::admin_service_client::AdminServiceClient;
use crate::proto::admin::{AddUserRequest, ListUsersRequest, RemoveUserRequest};

use super::{get_admin_socket_path, get_data_dir, ServerUserCommand};

pub(crate) async fn handle_user_command(cmd: &ServerUserCommand) -> Result<()> {
    let data_dir = get_data_dir(None);
    let socket_path = get_admin_socket_path(&data_dir);
    if !socket_path.exists() {
        anyhow::bail!("Server is not running. Start it first with: zem server start");
    }

    let path = socket_path.clone();
    let channel = Channel::from_static("unix://placeholder")
        .connect_with_connector(tower::service_fn(move |_| {
            let path = path.clone();
            async move {
                let stream = tokio::net::UnixStream::connect(path).await?;
                Ok::<_, std::io::Error>(TokioIo::new(stream))
            }
        }))
        .await
        .context("failed to connect to admin socket")?;

    let mut client = AdminServiceClient::new(channel);

    match cmd {
        ServerUserCommand::Add { username } => {
            let resp = client
                .add_user(AddUserRequest {
                    username: username.clone(),
                })
                .await
                .context("failed to add user")?
                .into_inner();
            println!("Created user: {} ({})", resp.username, resp.uuid);
        }
        ServerUserCommand::Rm { user: identifier } => {
            let resp = client
                .remove_user(RemoveUserRequest {
                    identifier: identifier.clone(),
                })
                .await
                .context("failed to remove user")?
                .into_inner();
            println!("Removed user: {} ({})", resp.username, resp.uuid);
        }
        ServerUserCommand::Ls => {
            let resp = client
                .list_users(ListUsersRequest {})
                .await
                .context("failed to list users")?
                .into_inner();
            if resp.users.is_empty() {
                println!("No users configured");
            } else {
                println!("Users:");
                for user in &resp.users {
                    println!("  {} ({})", user.username, user.uuid);
                }
            }
        }
    }

    Ok(())
}
