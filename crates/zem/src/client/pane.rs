use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn list_panes(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::zem::Pane>> {
        let client = self.require_client()?;
        let resp = client
            .list_panes(crate::zem::ListPanesRequest { workspace_id, ..Default::default() })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for p in &view.panes {
            result.push(p.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn list_panes_by_tab(&mut self, tab_id: i32) -> anyhow::Result<Vec<crate::zem::Pane>> {
        let client = self.require_client()?;
        let resp = client
            .list_panes(crate::zem::ListPanesRequest { tab_id: Some(tab_id), ..Default::default() })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for p in &view.panes {
            result.push(p.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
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
    ) -> anyhow::Result<crate::zem::Pane> {
        let client = self.require_client()?;
        let resp = client
            .create_pane(crate::zem::CreatePaneRequest {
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
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.pane.as_option()
            .ok_or_else(|| anyhow::anyhow!("pane not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn get_pane(&mut self, id: i32) -> anyhow::Result<crate::zem::Pane> {
        let client = self.require_client()?;
        let resp = client
            .get_pane(crate::zem::GetPaneRequest { id, ..Default::default() })
            .await?;
        let view = resp.view();
        view.pane.as_option()
            .ok_or_else(|| anyhow::anyhow!("pane not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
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
    ) -> anyhow::Result<crate::zem::Pane> {
        let client = self.require_client()?;
        let resp = client
            .update_pane(crate::zem::UpdatePaneRequest {
                id,
                name: name.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                status: status.map(|s| s.to_string()),
                width,
                height,
                position,
                column_idx,
                row_idx,
                collection: collection.map(|s| s.to_string()),
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.pane.as_option()
            .ok_or_else(|| anyhow::anyhow!("pane not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn delete_pane(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_pane(crate::zem::DeletePaneRequest { id, ..Default::default() }).await?;
        Ok(())
    }
}
