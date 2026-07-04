use super::GrpcClient;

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
            .execute_addon_command(crate::proto::ExecuteAddonCommandRequest {
                addon_id: addon_id.to_string(),
                command: command.to_string(),
                params: params.to_string(),
                pane_id,
                pane: pane.unwrap_or("").to_string(),
            })
            .await?
            .into_inner();

        let mut result = String::new();
        while let Some(msg) = stream.message().await? {
            if !msg.error.is_empty() {
                anyhow::bail!("{}", msg.error);
            }
            result.push_str(&msg.result);
            if msg.is_final {
                break;
            }
        }
        Ok(result)
    }

    pub async fn list_addons(&mut self) -> anyhow::Result<Vec<crate::proto::AddonInfo>> {
        let client = self.require_client()?;
        let resp = client
            .list_addons(crate::proto::ListAddonsRequest {})
            .await?;
        Ok(resp.into_inner().addons)
    }

    pub async fn watch_events(&mut self) -> anyhow::Result<tonic::Streaming<crate::proto::WatchEventsResponse>> {
        let client = self.require_client()?;
        let stream = client
            .watch_events(crate::proto::WatchEventsRequest {})
            .await?
            .into_inner();
        Ok(stream)
    }
}
