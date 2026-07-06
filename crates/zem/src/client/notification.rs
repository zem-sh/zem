use super::GrpcClient;
use buffa::MessageView;

impl GrpcClient {
    pub async fn push_notification(
        &mut self,
        title: &str,
        body: &str,
        level: &str,
        source: &str,
        scope_type: &str,
        scope_id: Option<i32>,
    ) -> anyhow::Result<crate::zem::Notification> {
        let client = self.require_client()?;
        let resp = client
            .push_notification(crate::zem::PushNotificationRequest {
                title: title.to_string(),
                body: body.to_string(),
                level: level.to_string(),
                source: source.to_string(),
                scope_type: scope_type.to_string(),
                scope_id,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        view.notification.as_option()
            .ok_or_else(|| anyhow::anyhow!("notification not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn list_notifications(
        &mut self,
        scope_type: Option<&str>,
        scope_id: Option<i32>,
        unread_only: Option<bool>,
    ) -> anyhow::Result<Vec<crate::zem::Notification>> {
        let client = self.require_client()?;
        let resp = client
            .list_notifications(crate::zem::ListNotificationsRequest {
                scope_type: scope_type.map(|s| s.to_string()),
                scope_id,
                unread_only,
                ..Default::default()
            })
            .await?;
        let view = resp.view();
        let mut result = Vec::new();
        for n in &view.notifications {
            result.push(n.to_owned_message().map_err(|e| anyhow::anyhow!(e))?);
        }
        Ok(result)
    }

    pub async fn read_notification(&mut self, id: i32) -> anyhow::Result<crate::zem::Notification> {
        let client = self.require_client()?;
        let resp = client
            .read_notification(crate::zem::ReadNotificationRequest { id, ..Default::default() })
            .await?;
        let view = resp.view();
        view.notification.as_option()
            .ok_or_else(|| anyhow::anyhow!("notification not found"))?
            .to_owned_message()
            .map_err(|e| anyhow::anyhow!(e))
    }

    pub async fn mark_notification_read(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .mark_notification_read(crate::zem::MarkNotificationReadRequest { id, ..Default::default() })
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_notification(crate::zem::RemoveNotificationRequest { id, ..Default::default() })
            .await?;
        Ok(())
    }
}
