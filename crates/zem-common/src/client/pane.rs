use super::GrpcClient;

impl GrpcClient {
    pub async fn list_panes(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::proto::Pane>> {
        let client = self.require_client()?;
        let resp = client
            .list_panes(crate::proto::ListPanesRequest { workspace_id, tab_id: None })
            .await?;
        Ok(resp.into_inner().panes)
    }

    pub async fn list_panes_by_tab(&mut self, tab_id: i32) -> anyhow::Result<Vec<crate::proto::Pane>> {
        let client = self.require_client()?;
        let resp = client
            .list_panes(crate::proto::ListPanesRequest { workspace_id: 0, tab_id: Some(tab_id) })
            .await?;
        Ok(resp.into_inner().panes)
    }

    pub async fn create_pane(
        &mut self,
        tab_id: i32,
        kind: &str,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
        description: Option<&str>,
        width: Option<f64>,
        height: Option<f64>,
        position: Option<u32>,
        column_idx: Option<u32>,
        row_idx: Option<u32>,
        extra: Option<&str>,
        collection: Option<&str>,
    ) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .create_pane(crate::proto::CreatePaneRequest {
                tab_id,
                kind: kind.to_string(),
                name: name.to_string(),
                icon: icon.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                width,
                height,
                position,
                column_idx,
                row_idx,
                extra: extra.map(|s| s.to_string()),
                collection: collection.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().pane.unwrap())
    }

    pub async fn get_pane(&mut self, id: i32) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .get_pane(crate::proto::GetPaneRequest { id })
            .await?;
        Ok(resp.into_inner().pane.ok_or_else(|| anyhow::anyhow!("pane not found"))?)
    }

    pub async fn update_pane(
        &mut self,
        id: i32,
        name: Option<&str>,
        cwd: Option<&str>,
        status: Option<&str>,
        width: Option<f64>,
        height: Option<f64>,
        column_idx: Option<u32>,
        row_idx: Option<u32>,
        position: Option<u32>,
        collection: Option<&str>,
    ) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .update_pane(crate::proto::UpdatePaneRequest {
                id,
                name: name.map(|s| s.to_string()),
                icon: None,
                description: None,
                cwd: cwd.map(|s| s.to_string()),
                status: status.map(|s| s.to_string()),
                width,
                height,
                position,
                column_idx,
                row_idx,
                extra: None,
                collection: collection.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().pane.unwrap())
    }

    pub async fn delete_pane(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_pane(crate::proto::DeletePaneRequest { id }).await?;
        Ok(())
    }
}
