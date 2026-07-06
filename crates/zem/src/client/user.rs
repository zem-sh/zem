use super::GrpcClient;

impl GrpcClient {
    pub async fn get_user_info(&mut self, uuid: &str) -> anyhow::Result<crate::zem::GetUserInfoResponse> {
        let client = self.require_client()?;
        let resp = client
            .get_user_info(crate::zem::GetUserInfoRequest {
                uuid: uuid.to_string(),
                ..Default::default()
            })
            .await?;
        Ok(resp.into_owned())
    }

    pub async fn set_focus(
        &mut self,
        focused_workspace_id: Option<i32>,
        focused_tab_id: Option<i32>,
        focused_pane_id: Option<i32>,
    ) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .set_focus(crate::zem::SetFocusRequest {
                focused_workspace_id,
                focused_tab_id,
                focused_pane_id,
                ..Default::default()
            })
            .await?;
        Ok(())
    }
}
