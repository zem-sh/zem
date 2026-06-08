use std::collections::HashMap;

use tonic::transport::Channel;

use crate::proto::maal_service_client::MaalServiceClient;

pub struct GrpcClient {
    inner: Option<MaalServiceClient<Channel>>,
}

impl GrpcClient {
    /// Create a disconnected client. Commands will fail until `connect_to` is called.
    pub fn disconnected() -> Self {
        Self { inner: None }
    }

    pub async fn connect(addr: &str) -> anyhow::Result<Self> {
        let channel = Channel::from_shared(addr.to_string())?
            .connect()
            .await?;
        Ok(Self {
            inner: Some(MaalServiceClient::new(channel)),
        })
    }

    /// Replace the inner client with one using a connected channel.
    pub async fn connect_to(&mut self, addr: &str) -> anyhow::Result<()> {
        let channel = Channel::from_shared(addr.to_string())?
            .connect()
            .await?;
        self.inner = Some(MaalServiceClient::new(channel));
        Ok(())
    }

    fn require_client(&mut self) -> anyhow::Result<&mut MaalServiceClient<Channel>> {
        self.inner.as_mut().ok_or_else(|| anyhow::anyhow!("not connected to gRPC server"))
    }

    /// Get direct access to the underlying gRPC client for streaming operations.
    /// This is needed for bidirectional streaming which requires special ownership.
    pub fn inner_mut(&mut self) -> anyhow::Result<&mut MaalServiceClient<Channel>> {
        self.require_client()
    }

    // ── Servers ──────────────────────────────────────────────────────────

    pub async fn list_servers(&mut self) -> anyhow::Result<Vec<crate::proto::Server>> {
        let client = self.require_client()?;
        let resp = client.list_servers(crate::proto::ListServersRequest {}).await?;
        Ok(resp.into_inner().servers)
    }

    pub async fn add_server(
        &mut self,
        name: &str,
        host: &str,
        port: u32,
        is_local: bool,
    ) -> anyhow::Result<crate::proto::Server> {
        let client = self.require_client()?;
        let resp = client
            .add_server(crate::proto::AddServerRequest {
                name: name.to_string(),
                host: host.to_string(),
                port,
                is_local,
            })
            .await?;
        Ok(resp.into_inner().server.unwrap())
    }

    pub async fn get_server(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Server> {
        let client = self.require_client()?;
        let resp = client
            .get_server(crate::proto::GetServerRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp
            .into_inner()
            .server
            .ok_or_else(|| anyhow::anyhow!("server not found"))?)
    }

    pub async fn remove_server(&mut self, uuid: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_server(crate::proto::RemoveServerRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn connect_server(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Server> {
        let client = self.require_client()?;
        let resp = client
            .connect_server(crate::proto::ConnectServerRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().server.unwrap())
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn list_workspaces(&mut self, server_uuid: &str) -> anyhow::Result<Vec<crate::proto::Workspace>> {
        let client = self.require_client()?;
        let resp = client
            .list_workspaces(crate::proto::ListWorkspacesRequest {
                server_uuid: server_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().workspaces)
    }

    pub async fn create_workspace(
        &mut self,
        server_uuid: &str,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .create_workspace(crate::proto::CreateWorkspaceRequest {
                server_uuid: server_uuid.to_string(),
                name: name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn get_workspace(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .get_workspace(crate::proto::GetWorkspaceRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp
            .into_inner()
            .workspace
            .ok_or_else(|| anyhow::anyhow!("workspace not found"))?)
    }

    pub async fn update_workspace(
        &mut self,
        uuid: &str,
        name: Option<&str>,
        cwd: Option<&str>,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .update_workspace(crate::proto::UpdateWorkspaceRequest {
                uuid: uuid.to_string(),
                name: name.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn delete_workspace(&mut self, uuid: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .delete_workspace(crate::proto::DeleteWorkspaceRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(())
    }

    // ── Panes ────────────────────────────────────────────────────────────

    pub async fn list_panes(&mut self, workspace_uuid: &str) -> anyhow::Result<Vec<crate::proto::Pane>> {
        let client = self.require_client()?;
        let resp = client
            .list_panes(crate::proto::ListPanesRequest {
                workspace_uuid: workspace_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().panes)
    }

    pub async fn create_pane(
        &mut self,
        workspace_uuid: &str,
        kind: &str,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
        description: Option<&str>,
        width: Option<f64>,
        height: Option<f64>,
        position: Option<u32>,
        tile_index: Option<u32>,
        pane_index: Option<u32>,
        extra: Option<&str>,
    ) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .create_pane(crate::proto::CreatePaneRequest {
                workspace_uuid: workspace_uuid.to_string(),
                kind: kind.to_string(),
                name: name.to_string(),
                icon: icon.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                width,
                height,
                position,
                tile_index,
                pane_index,
                extra: extra.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().pane.unwrap())
    }

    pub async fn get_pane(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .get_pane(crate::proto::GetPaneRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp
            .into_inner()
            .pane
            .ok_or_else(|| anyhow::anyhow!("pane not found"))?)
    }

    pub async fn update_pane(
        &mut self,
        uuid: &str,
        name: Option<&str>,
        cwd: Option<&str>,
        status: Option<&str>,
        width: Option<f64>,
        height: Option<f64>,
        tile_index: Option<u32>,
        pane_index: Option<u32>,
        position: Option<u32>,
    ) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .update_pane(crate::proto::UpdatePaneRequest {
                uuid: uuid.to_string(),
                name: name.map(|s| s.to_string()),
                icon: None,
                description: None,
                cwd: cwd.map(|s| s.to_string()),
                status: status.map(|s| s.to_string()),
                width,
                height,
                position,
                tile_index,
                pane_index,
                extra: None,
            })
            .await?;
        Ok(resp.into_inner().pane.unwrap())
    }

    pub async fn delete_pane(&mut self, uuid: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .delete_pane(crate::proto::DeletePaneRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(())
    }

    // ── Session ──────────────────────────────────────────────────────────

    pub async fn save_session(&mut self, server_uuid: &str, data: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .save_session(crate::proto::SaveSessionRequest {
                server_uuid: server_uuid.to_string(),
                data: data.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn load_session(&mut self, server_uuid: &str) -> anyhow::Result<String> {
        let client = self.require_client()?;
        let resp = client
            .load_session(crate::proto::LoadSessionRequest {
                server_uuid: server_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().data)
    }

    // ── Mise ─────────────────────────────────────────────────────────────

    pub async fn list_mise_tools(&mut self, cwd: Option<&str>) -> anyhow::Result<Vec<crate::proto::MiseTool>> {
        let client = self.require_client()?;
        let resp = client
            .list_mise_tools(crate::proto::ListMiseToolsRequest {
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().tools)
    }

    pub async fn list_mise_remote(&mut self, tool_name: Option<&str>) -> anyhow::Result<Vec<String>> {
        let client = self.require_client()?;
        let resp = client
            .list_mise_remote(crate::proto::ListMiseRemoteRequest {
                tool_name: tool_name.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().versions)
    }

    pub async fn install_mise_tool(&mut self, name: &str, version: Option<&str>) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .install_mise_tool(crate::proto::InstallMiseToolRequest {
                name: name.to_string(),
                version: version.map(|s| s.to_string()),
            })
            .await?;
        Ok(())
    }

    pub async fn uninstall_mise_tool(&mut self, name: &str, version: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .uninstall_mise_tool(crate::proto::UninstallMiseToolRequest {
                name: name.to_string(),
                version: version.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn list_mise_tasks(&mut self, cwd: Option<&str>) -> anyhow::Result<Vec<crate::proto::MiseTask>> {
        let client = self.require_client()?;
        let resp = client
            .list_mise_tasks(crate::proto::ListMiseTasksRequest {
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().tasks)
    }

    pub async fn run_mise_task(
        &mut self,
        task_name: &str,
        cwd: Option<&str>,
    ) -> anyhow::Result<tonic::Streaming<crate::proto::MiseTaskOutput>> {
        let client = self.require_client()?;
        let resp = client
            .run_mise_task(crate::proto::RunMiseTaskRequest {
                task_name: task_name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner())
    }

    pub async fn resolve_mise_env(
        &mut self,
        cwd: Option<&str>,
    ) -> anyhow::Result<HashMap<String, String>> {
        let client = self.require_client()?;
        let resp = client
            .resolve_mise_env(crate::proto::ResolveMiseEnvRequest {
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }

    pub async fn install_mise_all(&mut self, cwd: Option<&str>) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .install_mise_all(crate::proto::InstallMiseAllRequest {
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(())
    }

    pub async fn trust_mise_config(&mut self, path: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .trust_mise_config(crate::proto::TrustMiseConfigRequest {
                path: path.to_string(),
            })
            .await?;
        Ok(())
    }
}
