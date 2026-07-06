use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn list_variable(&mut self, workspace_id: i32, environment: &str) -> anyhow::Result<Vec<crate::zem::Variable>> {
        let client = self.require_client()?;
        let resp = client
            .list_variable(crate::zem::ListVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for v in &view.vars {
            result.push(v.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn get_variable(&mut self, workspace_id: i32, environment: &str, key: &str) -> anyhow::Result<crate::zem::Variable> {
        let client = self.require_client()?;
        let resp = client
            .get_variable(crate::zem::GetVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.var.as_option()
            .ok_or_else(|| anyhow::anyhow!("variable not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn set_variable(
        &mut self,
        workspace_id: i32,
        environment: &str,
        key: &str,
        value: &str,
    ) -> anyhow::Result<crate::zem::Variable> {
        let client = self.require_client()?;
        let resp = client
            .set_variable(crate::zem::SetVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
                value: value.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.var.as_option()
            .ok_or_else(|| anyhow::anyhow!("variable not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn remove_variable(&mut self, workspace_id: i32, environment: &str, key: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.remove_variable(crate::zem::RemoveVariableRequest {
            workspace_id,
            environment: environment.to_string(),
            key: key.to_string(),
            ..Default::default()
        }).await?;
        Ok(())
    }

    pub async fn resolve_variable(&mut self, workspace_id: i32, environment: &str) -> anyhow::Result<std::collections::HashMap<String, String>> {
        let client = self.require_client()?;
        let resp = client
            .resolve_variable(crate::zem::ResolveVariableRequest {
                workspace_id,
                environment: environment.to_string(),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        Ok(view.vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
    }
}
