use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn list_tabs(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::zem::Tab>> {
        let client = self.require_client()?;
        let resp = client
            .list_tabs(crate::zem::ListTabsRequest { workspace_id, ..Default::default() })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for t in &view.tabs {
            result.push(t.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn create_tab(
        &mut self,
        workspace_id: i32,
        name: &str,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::zem::Tab> {
        let client = self.require_client()?;
        let resp = client
            .create_tab(crate::zem::CreateTabRequest {
                workspace_id,
                name: name.to_string(),
                icon: icon.map(|s| s.to_string()),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.tab.as_option()
            .ok_or_else(|| anyhow::anyhow!("tab not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn update_tab(
        &mut self,
        id: i32,
        name: Option<&str>,
        icon: Option<&str>,
        position: Option<u32>,
        pinned: Option<bool>,
    ) -> anyhow::Result<crate::zem::Tab> {
        let client = self.require_client()?;
        let resp = client
            .update_tab(crate::zem::UpdateTabRequest {
                id,
                name: name.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
                position,
                pinned,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.tab.as_option()
            .ok_or_else(|| anyhow::anyhow!("tab not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn delete_tab(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_tab(crate::zem::DeleteTabRequest { id, ..Default::default() }).await?;
        Ok(())
    }
}
