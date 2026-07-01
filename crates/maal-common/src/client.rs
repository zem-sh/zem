use tonic::transport::Channel;

use crate::proto::maal_service_client::MaalServiceClient;

pub struct GrpcClient {
    inner: Option<MaalServiceClient<Channel>>,
    user_uuid: Option<String>,
}

impl GrpcClient {
    /// Create a disconnected client. Commands will fail until `connect_to` is called.
    pub fn disconnected() -> Self {
        Self { inner: None, user_uuid: None }
    }

    pub async fn connect(addr: &str, user_uuid: &str) -> anyhow::Result<Self> {
        let channel = Channel::from_shared(addr.to_string())?
            .connect()
            .await?;
        Ok(Self {
            inner: Some(MaalServiceClient::new(channel)),
            user_uuid: Some(user_uuid.to_string()),
        })
    }

    /// Replace the inner client with one using a connected channel.
    pub async fn connect_to(&mut self, addr: &str, user_uuid: &str) -> anyhow::Result<()> {
        let channel = Channel::from_shared(addr.to_string())?
            .connect()
            .await?;
        self.inner = Some(MaalServiceClient::new(channel));
        self.user_uuid = Some(user_uuid.to_string());
        Ok(())
    }

    fn require_client(&mut self) -> anyhow::Result<&mut MaalServiceClient<Channel>> {
        self.inner.as_mut().ok_or_else(|| anyhow::anyhow!("not connected to gRPC server"))
    }

    /// Get direct access to the underlying gRPC client for streaming operations.
    pub fn inner_mut(&mut self) -> anyhow::Result<&mut MaalServiceClient<Channel>> {
        self.require_client()
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn list_workspaces(&mut self) -> anyhow::Result<Vec<crate::proto::Workspace>> {
        let client = self.require_client()?;
        let resp = client
            .list_workspaces(crate::proto::ListWorkspacesRequest {})
            .await?;
        Ok(resp.into_inner().workspaces)
    }

    pub async fn create_workspace(
        &mut self,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .create_workspace(crate::proto::CreateWorkspaceRequest {
                name: name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn get_workspace(&mut self, id: i32) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .get_workspace(crate::proto::GetWorkspaceRequest { id })
            .await?;
        Ok(resp.into_inner().workspace.ok_or_else(|| anyhow::anyhow!("workspace not found"))?)
    }

    pub async fn update_workspace(
        &mut self,
        id: i32,
        name: Option<&str>,
        cwd: Option<&str>,
        icon: Option<&str>,
        pinned: Option<bool>,
        active_environment_id: Option<i32>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .update_workspace(crate::proto::UpdateWorkspaceRequest {
                id,
                name: name.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
                pinned,
                active_environment_id,
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn delete_workspace(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_workspace(crate::proto::DeleteWorkspaceRequest { id }).await?;
        Ok(())
    }

    // ── Environments ─────────────────────────────────────────────────────

    pub async fn list_environments(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::proto::Environment>> {
        let client = self.require_client()?;
        let resp = client
            .list_environments(crate::proto::ListEnvironmentsRequest { workspace_id })
            .await?;
        Ok(resp.into_inner().environments)
    }

    pub async fn create_environment(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<crate::proto::Environment> {
        let client = self.require_client()?;
        let resp = client
            .create_environment(crate::proto::CreateEnvironmentRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        Ok(resp.into_inner().environment.unwrap())
    }

    pub async fn delete_environment(&mut self, id: i32) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client.delete_environment(crate::proto::DeleteEnvironmentRequest { id }).await?;
        Ok(())
    }

    // ── Env ──────────────────────────────────────────────────────────────

    pub async fn list_env(&mut self, workspace_id: i32, environment: &str) -> anyhow::Result<Vec<crate::proto::Env>> {
        let client = self.require_client()?;
        let resp = client
            .list_env(crate::proto::ListEnvRequest {
                workspace_id,
                environment: environment.to_string(),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }

    pub async fn get_env(&mut self, workspace_id: i32, environment: &str, key: &str) -> anyhow::Result<crate::proto::Env> {
        let client = self.require_client()?;
        let resp = client
            .get_env(crate::proto::GetEnvRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
            })
            .await?;
        Ok(resp.into_inner().var.unwrap())
    }

    pub async fn set_env(&mut self, workspace_id: i32, environment: &str, key: &str, value: &str) -> anyhow::Result<crate::proto::Env> {
        let client = self.require_client()?;
        let resp = client
            .set_env(crate::proto::SetEnvRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
            .await?;
        Ok(resp.into_inner().var.unwrap())
    }

    pub async fn remove_env(&mut self, workspace_id: i32, environment: &str, key: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_env(crate::proto::RemoveEnvRequest {
                workspace_id,
                environment: environment.to_string(),
                key: key.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn resolve_env(&mut self, workspace_id: i32, environment: &str) -> anyhow::Result<std::collections::HashMap<String, String>> {
        let client = self.require_client()?;
        let resp = client
            .resolve_env(crate::proto::ResolveEnvRequest {
                workspace_id,
                environment: environment.to_string(),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    pub async fn list_tasks(&mut self, workspace_id: i32) -> anyhow::Result<Vec<crate::proto::Task>> {
        let client = self.require_client()?;
        let resp = client
            .list_tasks(crate::proto::ListTasksRequest { workspace_id })
            .await?;
        Ok(resp.into_inner().tasks)
    }

    pub async fn get_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .get_task(crate::proto::GetTaskRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn add_task(
        &mut self,
        workspace_id: i32,
        name: &str,
        command: &str,
        description: Option<&str>,
        depends: &[String],
    ) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .add_task(crate::proto::AddTaskRequest {
                workspace_id,
                name: name.to_string(),
                command: command.to_string(),
                description: description.map(|s| s.to_string()),
                depends: depends.to_vec(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn update_task(
        &mut self,
        workspace_id: i32,
        name: &str,
        command: Option<&str>,
        description: Option<&str>,
        depends: Option<&[String]>,
    ) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .update_task(crate::proto::UpdateTaskRequest {
                workspace_id,
                name: name.to_string(),
                command: command.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                depends: depends.unwrap_or(&[]).to_vec(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn remove_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_task(crate::proto::RemoveTaskRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn run_task(&mut self, workspace_id: i32, name: &str) -> anyhow::Result<(i32, String)> {
        let client = self.require_client()?;
        let resp = client
            .run_task(crate::proto::RunTaskRequest {
                workspace_id,
                name: name.to_string(),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.exit_code, r.output))
    }

    // ── Tabs ──────────────────────────────────────────────────────────────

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

    // ── Panes ────────────────────────────────────────────────────────────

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

    // ── Notifications ─────────────────────────────────────────────────────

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

    // ── User Info ────────────────────────────────────────────────────────

    pub async fn get_user_info(&mut self, uuid: &str) -> anyhow::Result<(String, String)> {
        let client = self.require_client()?;
        let resp = client
            .get_user_info(crate::proto::GetUserInfoRequest { uuid: uuid.to_string() })
            .await?;
        let r = resp.into_inner();
        Ok((r.uuid, r.username))
    }

    pub async fn set_focus(
        &mut self,
        focused_workspace_id: Option<i32>,
        focused_tab_id: Option<i32>,
        focused_pane_id: Option<i32>,
    ) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .set_focus(crate::proto::SetFocusRequest {
                focused_workspace_id,
                focused_tab_id,
                focused_pane_id,
            })
            .await?;
        Ok(())
    }

    // ── Addons ────────────────────────────────────────────────────────────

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
