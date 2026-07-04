use super::GrpcClient;

impl GrpcClient {
    pub async fn list_environments(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::proto::Environment>> {
        let client = self.require_client()?;
        let resp = client
            .list_environments(crate::proto::ListEnvironmentsRequest { workspace_id })
            .await?;
        Ok(resp.into_inner().environments)
    }

    pub async fn create_environment(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<crate::proto::Environment> {
        let client = self.require_client()?;
        let resp = client
            .create_environment(crate::proto::CreateEnvironmentRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        Ok(resp.into_inner().environment.unwrap())
    }

    pub async fn delete_environment(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_environment(crate::proto::DeleteEnvironmentRequest { id }).await?;
        Ok(())
    }
}
