use crate::client::GrpcClient;

/// Resolve a workspace identifier (ID or name) to a numeric workspace ID.
pub async fn resolve_workspace_id(client: &mut GrpcClient, input: &str) -> anyhow::Result<i32> {
    if let Ok(id) = input.parse::<i32>() {
        return Ok(id);
    }

    let workspaces = client.list_workspaces(0).await?;
    if let Some(ws) = workspaces.iter().find(|w| w.name == input) {
        return Ok(ws.id);
    }

    anyhow::bail!("workspace '{}' not found", input);
}

/// Resolve an environment name. If provided, use it directly.
/// Otherwise, look up the workspace's active environment.
pub async fn resolve_environment(
    client: &mut GrpcClient,
    ws_id: i32,
    environment: Option<&str>,
) -> anyhow::Result<String> {
    if let Some(name) = environment {
        return Ok(name.to_string());
    }

    let ws = client.get_workspace(ws_id).await?;
    if let Some(active_id) = ws.active_environment_id {
        let envs = client.list_environments(ws_id).await?;
        if let Some(env) = envs.iter().find(|e| e.id == active_id) {
            return Ok(env.name.clone());
        }
    }

    anyhow::bail!("no environment specified and no active environment set for this workspace");
}
