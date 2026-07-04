use super::GrpcClient;

impl GrpcClient {
    pub async fn list_tabs(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::proto::Tab>> {
        let client = self.require_client()?;
        let resp = client
            .list_tabs(crate::proto::ListTabsRequest { workspace_id })
            .await?;
        Ok(resp.into_inner().tabs)
    }

    pub async fn create_tab(&mut self, workspace_id: i32, name: &str, icon: Option<&str>) -> anyhow::Result<crate::proto::Tab> {
        let client = self.require_client()?;
        let resp = client
            .create_tab(crate::proto::CreateTabRequest {
                workspace_id,
                name: name.to_string(),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().tab.unwrap())
    }

    pub async fn update_tab(&mut self, id: i32, name: Option<&str>, icon: Option<&str>, position: Option<u32>, pinned: Option<bool>) -> anyhow::Result<crate::proto::Tab> {
        let client = self.require_client()?;
        let resp = client
            .update_tab(crate::proto::UpdateTabRequest {
                id,
                name: name.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
                position,
                pinned,
            })
            .await?;
        Ok(resp.into_inner().tab.unwrap())
    }

    pub async fn delete_tab(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_tab(crate::proto::DeleteTabRequest { id }).await?;
        Ok(())
    }
}
