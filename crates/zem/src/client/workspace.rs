use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn list_workspaces(&mut self, session_id: i32) -> anyhow::Result<Vec<crate::zem::Workspace>> {
        let client = self.require_client()?;
        let resp = client
            .list_workspaces(crate::zem::ListWorkspacesRequest {
                session_id,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for w in &view.workspaces {
            result.push(w.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn create_workspace(
        &mut self,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
        session_id: i32,
    ) -> anyhow::Result<crate::zem::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .create_workspace(crate::zem::CreateWorkspaceRequest {
                name: name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
                session_id: Some(session_id),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.workspace.as_option()
            .ok_or_else(|| anyhow::anyhow!("workspace not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn get_workspace(&mut self, id: i32) -> anyhow::Result<crate::zem::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .get_workspace(crate::zem::GetWorkspaceRequest { id, ..Default::default() })
            .await?;
        let view = resp.view();
        view.workspace.as_option()
            .ok_or_else(|| anyhow::anyhow!("workspace not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn update_workspace(
        &mut self,
        id: i32,
        name: Option<&str>,
        cwd: Option<&str>,
        icon: Option<&str>,
        pinned: Option<bool>,
        active_environment_id: Option<i32>,
    ) -> anyhow::Result<crate::zem::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .update_workspace(crate::zem::UpdateWorkspaceRequest {
                id,
                name: name.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
                pinned,
                active_environment_id,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.workspace.as_option()
            .ok_or_else(|| anyhow::anyhow!("workspace not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn delete_workspace(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_workspace(crate::zem::DeleteWorkspaceRequest { id, ..Default::default() }).await?;
        Ok(())
    }
}
