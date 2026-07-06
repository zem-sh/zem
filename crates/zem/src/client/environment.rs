use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn list_environments(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::zem::Environment>> {
        let client = self.require_client()?;
        let resp = client
            .list_environments(crate::zem::ListEnvironmentsRequest { workspace_id, ..Default::default() })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for e in &view.environments {
            result.push(e.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn create_environment(
        &mut self,
        workspace_id: i32,
        name: &str,
    ) -> anyhow::Result<crate::zem::Environment> {
        let client = self.require_client()?;
        let resp = client
            .create_environment(crate::zem::CreateEnvironmentRequest {
                workspace_id,
                name: name.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.environment.as_option()
            .ok_or_else(|| anyhow::anyhow!("environment not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn delete_environment(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_environment(crate::zem::DeleteEnvironmentRequest { id, ..Default::default() }).await?;
        Ok(())
    }
}
