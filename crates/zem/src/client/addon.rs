use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn execute_addon_command(
        &mut self,
        addon_id: &str,
        command: &str,
        params: &str,
        pane: Option<&str>,
        pane_id: Option<i32>,
    ) -> anyhow::Result<String> {
        let client = self.require_client()?;
        let mut stream = client
            .execute_addon_command(crate::zem::ExecuteAddonCommandRequest {
                addon_id: addon_id.to_string(),
                command: command.to_string(),
                params: params.to_string(),
                pane_id,
                pane: pane.unwrap_or("").to_string(),
                ..Default::default()
            })
            .await?;

        let mut result = String::new();
        while let Some(msg) = stream.message().await? {
            if !msg.error().is_empty() {
                anyhow::bail!("{}", msg.error());
            }
            result.push_str(msg.result());
            if msg.is_final() {
                break;
            }
        }
        Ok(result)
    }

    pub async fn list_addons(&mut self) -> anyhow::Result<Vec<crate::zem::AddonInfo>> {
        let client = self.require_client()?;
        let resp = client
            .list_addons(crate::zem::ListAddonsRequest { ..Default::default() })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for a in &view.addons {
            result.push(a.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn update_addon_status(
        &mut self,
        addon_id: &str,
        status_id: &str,
        view: Vec<crate::zem::StatusElement>,
        options_json: &str,
    ) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.update_addon_status(crate::zem::UpdateAddonStatusRequest {
            addon_id: addon_id.to_string(),
            status_id: status_id.to_string(),
            view,
            options_json: options_json.to_string(),
            ..Default::default()
        }).await?;
        Ok(())
    }

    pub async fn watch_events(&mut self) -> anyhow::Result<connectrpc::client::ServerStream<hyper::body::Incoming, crate::zem::WatchEventsResponseView<'static>>> {
        let client = self.require_client()?;
        let stream = client
            .watch_events(crate::zem::WatchEventsRequest { ..Default::default() })
            .await?;
        Ok(stream)
    }
}
