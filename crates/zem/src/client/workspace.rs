use super::GrpcClient;

impl GrpcClient {
    pub async fn list_workspaces(&mut self) -> anyhow::Result<Vec<crate::proto::Workspace>> {
        let client = self.require_client()?;
        let resp = client
            .list_workspaces(crate::proto::ListWorkspacesRequest {})
            .await?;
        Ok(resp.into_inner().workspaces)
    }

    pub async fn create_workspace(
        &mut self,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .create_workspace(crate::proto::CreateWorkspaceRequest {
                name: name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn get_workspace(&mut self, id: i32) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .get_workspace(crate::proto::GetWorkspaceRequest { id })
            .await?;
        Ok(resp.into_inner().workspace.ok_or_else(|| anyhow::anyhow!("workspace not found"))?)
    }

    pub async fn update_workspace(
        &mut self,
        id: i32,
        name: Option<&str>,
        cwd: Option<&str>,
        icon: Option<&str>,
        pinned: Option<bool>,
        active_environment_id: Option<i32>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .update_workspace(crate::proto::UpdateWorkspaceRequest {
                id,
                name: name.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
                pinned,
                active_environment_id,
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn delete_workspace(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_workspace(crate::proto::DeleteWorkspaceRequest { id }).await?;
        Ok(())
    }
}
