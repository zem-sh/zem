use super::GrpcClient;

impl GrpcClient {
    pub async fn push_notification(
        &mut self,
        title: &str,
        body: &str,
        level: &str,
        source: &str,
        scope_type: &str,
        scope_id: Option<i32>,
    ) -> anyhow::Result<crate::proto::Notification> {
        let client = self.require_client()?;
        let resp = client
            .push_notification(crate::proto::PushNotificationRequest {
                title: title.to_string(),
                body: body.to_string(),
                level: level.to_string(),
                source: source.to_string(),
                scope_type: scope_type.to_string(),
                scope_id,
            })
            .await?;
        Ok(resp.into_inner().notification.unwrap())
    }

    pub async fn list_notifications(
        &mut self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        unread_only: Option<bool>,
    ) -> anyhow::Result<Vec<crate::proto::Notification>> {
        let client = self.require_client()?;
        let resp = client
            .list_notifications(crate::proto::ListNotificationsRequest {
                scope_type: scope_type.map(|s| s.to_string()),
                scope_id,
                unread_only,
            })
            .await?;
        Ok(resp.into_inner().notifications)
    }

    pub async fn read_notification(&mut self, id: i32) -> anyhow::Result<crate::proto::Notification> {
        let client = self.require_client()?;
        let resp = client.read_notification(crate::proto::ReadNotificationRequest { id }).await?;
        Ok(resp.into_inner().notification.unwrap())
    }

    pub async fn mark_notification_read(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.mark_notification_read(crate::proto::MarkNotificationReadRequest { id }).await?;
        Ok(())
    }

    pub async fn remove_notification(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.remove_notification(crate::proto::RemoveNotificationRequest { id }).await?;
        Ok(())
    }
}
