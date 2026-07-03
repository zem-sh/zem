use super::GrpcClient;

impl GrpcClient {
    pub async fn list_variable(
        &mut self,
        workspace_id: i32,
        environment: &str,
    ) -> anyhow::Result<Vec<crate::proto::Variable>> {
        let client = self.require_client()?;
        let resp = client
            .list_variable(crate::proto::ListVariableRequest {
                workspace_id,
                environment: environment.to_string(),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }

    pub async fn get_variable(
        &mut self,
        workspace_id: i32,
        environment: &str,
        key: &str,
    ) -> anyhow::Result<crate::proto::Variable> {
        let client = self.require_client()?;
        let resp = client
            .get_variable(crate::proto::GetVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
            })
            .await?;
        Ok(resp.into_inner().var.unwrap())
    }

    pub async fn set_variable(
        &mut self,
        workspace_id: i32,
        environment: &str,
        key: &str,
        value: &str,
    ) -> anyhow::Result<crate::proto::Variable> {
        let client = self.require_client()?;
        let resp = client
            .set_variable(crate::proto::SetVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
            .await?;
        Ok(resp.into_inner().var.unwrap())
    }

    pub async fn remove_variable(
        &mut self,
        workspace_id: i32,
        environment: &str,
        key: &str,
    ) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_variable(crate::proto::RemoveVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn resolve_variable(
        &mut self,
        workspace_id: i32,
        environment: &str,
    ) -> anyhow::Result<std::collections::HashMap<String, String>> {
        let client = self.require_client()?;
        let resp = client
            .resolve_variable(crate::proto::ResolveVariableRequest {
                workspace_id,
                environment: environment.to_string(),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }
}
