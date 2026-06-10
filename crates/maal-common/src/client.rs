use std::collections::HashMap;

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
    /// This is needed for bidirectional streaming which requires special ownership.
    pub fn inner_mut(&mut self) -> anyhow::Result<&mut MaalServiceClient<Channel>> {
        self.require_client()
    }

    // ── Servers ──────────────────────────────────────────────────────────

    pub async fn list_servers(&mut self) -> anyhow::Result<Vec<crate::proto::Server>> {
        let client = self.require_client()?;
        let resp = client.list_servers(crate::proto::ListServersRequest {}).await?;
        Ok(resp.into_inner().servers)
    }

    pub async fn add_server(
        &mut self,
        name: &str,
        host: &str,
        port: u32,
        is_local: bool,
    ) -> anyhow::Result<crate::proto::Server> {
        let client = self.require_client()?;
        let resp = client
            .add_server(crate::proto::AddServerRequest {
                name: name.to_string(),
                host: host.to_string(),
                port,
                is_local,
            })
            .await?;
        Ok(resp.into_inner().server.unwrap())
    }

    pub async fn get_server(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Server> {
        let client = self.require_client()?;
        let resp = client
            .get_server(crate::proto::GetServerRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp
            .into_inner()
            .server
            .ok_or_else(|| anyhow::anyhow!("server not found"))?)
    }

    pub async fn remove_server(&mut self, uuid: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_server(crate::proto::RemoveServerRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn connect_server(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Server> {
        let client = self.require_client()?;
        let resp = client
            .connect_server(crate::proto::ConnectServerRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().server.unwrap())
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    pub async fn list_workspaces(&mut self, server_uuid: &str) -> anyhow::Result<Vec<crate::proto::Workspace>> {
        let client = self.require_client()?;
        let resp = client
            .list_workspaces(crate::proto::ListWorkspacesRequest {
                server_uuid: server_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().workspaces)
    }

    pub async fn create_workspace(
        &mut self,
        server_uuid: &str,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .create_workspace(crate::proto::CreateWorkspaceRequest {
                server_uuid: server_uuid.to_string(),
                name: name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn get_workspace(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .get_workspace(crate::proto::GetWorkspaceRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp
            .into_inner()
            .workspace
            .ok_or_else(|| anyhow::anyhow!("workspace not found"))?)
    }

    pub async fn update_workspace(
        &mut self,
        uuid: &str,
        name: Option<&str>,
        cwd: Option<&str>,
        icon: Option<&str>,
    ) -> anyhow::Result<crate::proto::Workspace> {
        let client = self.require_client()?;
        let resp = client
            .update_workspace(crate::proto::UpdateWorkspaceRequest {
                uuid: uuid.to_string(),
                name: name.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                icon: icon.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().workspace.unwrap())
    }

    pub async fn delete_workspace(&mut self, uuid: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .delete_workspace(crate::proto::DeleteWorkspaceRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(())
    }

    // ── Panes ────────────────────────────────────────────────────────────

    pub async fn list_panes(&mut self, workspace_uuid: &str) -> anyhow::Result<Vec<crate::proto::Pane>> {
        let client = self.require_client()?;
        let resp = client
            .list_panes(crate::proto::ListPanesRequest {
                workspace_uuid: workspace_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().panes)
    }

    pub async fn create_pane(
        &mut self,
        workspace_uuid: &str,
        kind: &str,
        name: &str,
        cwd: Option<&str>,
        icon: Option<&str>,
        description: Option<&str>,
        width: Option<f64>,
        height: Option<f64>,
        position: Option<u32>,
        tile_index: Option<u32>,
        pane_index: Option<u32>,
        extra: Option<&str>,
    ) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .create_pane(crate::proto::CreatePaneRequest {
                workspace_uuid: workspace_uuid.to_string(),
                kind: kind.to_string(),
                name: name.to_string(),
                icon: icon.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                cwd: cwd.map(|s| s.to_string()),
                width,
                height,
                position,
                tile_index,
                pane_index,
                extra: extra.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().pane.unwrap())
    }

    pub async fn get_pane(&mut self, uuid: &str) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .get_pane(crate::proto::GetPaneRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(resp
            .into_inner()
            .pane
            .ok_or_else(|| anyhow::anyhow!("pane not found"))?)
    }

    pub async fn update_pane(
        &mut self,
        uuid: &str,
        name: Option<&str>,
        cwd: Option<&str>,
        status: Option<&str>,
        width: Option<f64>,
        height: Option<f64>,
        tile_index: Option<u32>,
        pane_index: Option<u32>,
        position: Option<u32>,
    ) -> anyhow::Result<crate::proto::Pane> {
        let client = self.require_client()?;
        let resp = client
            .update_pane(crate::proto::UpdatePaneRequest {
                uuid: uuid.to_string(),
                name: name.map(|s| s.to_string()),
                icon: None,
                description: None,
                cwd: cwd.map(|s| s.to_string()),
                status: status.map(|s| s.to_string()),
                width,
                height,
                position,
                tile_index,
                pane_index,
                extra: None,
            })
            .await?;
        Ok(resp.into_inner().pane.unwrap())
    }

    pub async fn delete_pane(&mut self, uuid: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .delete_pane(crate::proto::DeletePaneRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        Ok(())
    }

    // ── Session ──────────────────────────────────────────────────────────

    pub async fn save_session(&mut self, server_uuid: &str, data: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .save_session(crate::proto::SaveSessionRequest {
                server_uuid: server_uuid.to_string(),
                data: data.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn load_session(&mut self, server_uuid: &str) -> anyhow::Result<String> {
        let client = self.require_client()?;
        let resp = client
            .load_session(crate::proto::LoadSessionRequest {
                server_uuid: server_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().data)
    }

    // ── Addons ────────────────────────────────────────────────────────────

    pub async fn pane_addon_commands(
        &mut self,
        pane_uuid: &str,
    ) -> anyhow::Result<Vec<crate::proto::AddonCommandDef>> {
        let client = self.require_client()?;
        let resp = client
            .pane_addon_commands(crate::proto::PaneAddonCommandsRequest {
                pane_uuid: pane_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().commands)
    }

    pub async fn run_addon_command(
        &mut self,
        pane_uuid: &str,
        command: &str,
        params: &str,
    ) -> anyhow::Result<(bool, String, Option<String>)> {
        let client = self.require_client()?;
        let resp = client
            .run_addon_command(crate::proto::RunAddonCommandRequest {
                pane_uuid: pane_uuid.to_string(),
                command: command.to_string(),
                params: params.to_string(),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.success, r.data, r.error))
    }

    pub async fn list_addons(&mut self) -> anyhow::Result<Vec<crate::proto::AddonInfo>> {
        let client = self.require_client()?;
        let resp = client
            .list_addons(crate::proto::ListAddonsRequest {})
            .await?;
        Ok(resp.into_inner().addons)
    }

    // ── Workspace Addons ──────────────────────────────────────────────────

    pub async fn workspace_addon_commands(
        &mut self,
        workspace_uuid: &str,
    ) -> anyhow::Result<Vec<crate::proto::WorkspaceAddonCommandDef>> {
        let client = self.require_client()?;
        let resp = client
            .workspace_addon_commands(crate::proto::WorkspaceAddonCommandsRequest {
                workspace_uuid: workspace_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().commands)
    }

    pub async fn run_workspace_addon_command(
        &mut self,
        workspace_uuid: &str,
        command: &str,
        params: &str,
    ) -> anyhow::Result<(bool, String, Option<String>)> {
        let client = self.require_client()?;
        let resp = client
            .run_workspace_addon_command(crate::proto::RunWorkspaceAddonCommandRequest {
                workspace_uuid: workspace_uuid.to_string(),
                command: command.to_string(),
                params: params.to_string(),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.success, r.data, r.error))
    }

    pub async fn list_workspace_addons(&mut self) -> anyhow::Result<Vec<crate::proto::WorkspaceAddonInfo>> {
        let client = self.require_client()?;
        let resp = client
            .list_workspace_addons(crate::proto::ListWorkspaceAddonsRequest {})
            .await?;
        Ok(resp.into_inner().addons)
    }

    // ── Notifications ─────────────────────────────────────────────────────

    pub async fn push_notification(
        &mut self,
        title: &str,
        body: &str,
        level: &str,
        source: &str,
        scope_type: &str,
        scope_uuid: Option<&str>,
    ) -> anyhow::Result<crate::proto::Notification> {
        let client = self.require_client()?;
        let resp = client
            .push_notification(crate::proto::PushNotificationRequest {
                title: title.to_string(),
                body: body.to_string(),
                level: level.to_string(),
                source: source.to_string(),
                scope_type: scope_type.to_string(),
                scope_uuid: scope_uuid.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().notification.unwrap())
    }

    pub async fn list_notifications(
        &mut self,
        scope_type: Option<&str>,
        scope_uuid: Option<&str>,
        unread_only: Option<bool>,
    ) -> anyhow::Result<Vec<crate::proto::Notification>> {
        let client = self.require_client()?;
        let resp = client
            .list_notifications(crate::proto::ListNotificationsRequest {
                scope_type: scope_type.map(|s| s.to_string()),
                scope_uuid: scope_uuid.map(|s| s.to_string()),
                unread_only,
            })
            .await?;
        Ok(resp.into_inner().notifications)
    }

    pub async fn read_notification(&mut self, id: &str) -> anyhow::Result<crate::proto::Notification> {
        let client = self.require_client()?;
        let resp = client
            .read_notification(crate::proto::ReadNotificationRequest {
                id: id.to_string(),
            })
            .await?;
        Ok(resp.into_inner().notification.unwrap())
    }

    pub async fn mark_notification_read(&mut self, id: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .mark_notification_read(crate::proto::MarkNotificationReadRequest {
                id: id.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn remove_notification(&mut self, id: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_notification(crate::proto::RemoveNotificationRequest {
                id: id.to_string(),
            })
            .await?;
        Ok(())
    }

    // ── Dev Tools ────────────────────────────────────────────────────────

    pub async fn list_dev_tools(&mut self, workspace_uuid: &str) -> anyhow::Result<Vec<crate::proto::DevTool>> {
        let client = self.require_client()?;
        let resp = client
            .list_dev_tools(crate::proto::ListDevToolsRequest {
                workspace_uuid: workspace_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().tools)
    }

    pub async fn add_dev_tool(&mut self, workspace_uuid: &str, name: &str, version: Option<&str>) -> anyhow::Result<crate::proto::DevTool> {
        let client = self.require_client()?;
        let resp = client
            .add_dev_tool(crate::proto::AddDevToolRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
                version: version.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().tool.unwrap())
    }

    pub async fn remove_dev_tool(&mut self, workspace_uuid: &str, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_dev_tool(crate::proto::RemoveDevToolRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn install_dev_tool(&mut self, workspace_uuid: &str, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .install_dev_tool(crate::proto::InstallDevToolRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn uninstall_dev_tool(&mut self, workspace_uuid: &str, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .uninstall_dev_tool(crate::proto::UninstallDevToolRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn list_dev_tool_versions(&mut self, workspace_uuid: &str, tool_name: &str) -> anyhow::Result<Vec<String>> {
        let client = self.require_client()?;
        let resp = client
            .list_dev_tool_versions(crate::proto::ListDevToolVersionsRequest {
                workspace_uuid: workspace_uuid.to_string(),
                tool_name: tool_name.to_string(),
            })
            .await?;
        Ok(resp.into_inner().versions)
    }

    // ── Environment Variables ────────────────────────────────────────────

    pub async fn list_env_vars(&mut self, workspace_uuid: &str) -> anyhow::Result<Vec<crate::proto::EnvVar>> {
        let client = self.require_client()?;
        let resp = client
            .list_env_vars(crate::proto::ListEnvVarsRequest {
                workspace_uuid: workspace_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }

    pub async fn get_env_var(&mut self, workspace_uuid: &str, key: &str) -> anyhow::Result<crate::proto::EnvVar> {
        let client = self.require_client()?;
        let resp = client
            .get_env_var(crate::proto::GetEnvVarRequest {
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
            })
            .await?;
        Ok(resp.into_inner().var.unwrap())
    }

    pub async fn set_env_var(&mut self, workspace_uuid: &str, key: &str, value: &str) -> anyhow::Result<crate::proto::EnvVar> {
        let client = self.require_client()?;
        let resp = client
            .set_env_var(crate::proto::SetEnvVarRequest {
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
                value: value.to_string(),
            })
            .await?;
        Ok(resp.into_inner().var.unwrap())
    }

    pub async fn remove_env_var(&mut self, workspace_uuid: &str, key: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_env_var(crate::proto::RemoveEnvVarRequest {
                workspace_uuid: workspace_uuid.to_string(),
                key: key.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn resolve_env(&mut self, workspace_uuid: &str, cwd: Option<&str>) -> anyhow::Result<std::collections::HashMap<String, String>> {
        let client = self.require_client()?;
        let resp = client
            .resolve_env(crate::proto::ResolveEnvRequest {
                workspace_uuid: workspace_uuid.to_string(),
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().vars)
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    pub async fn list_tasks(&mut self, workspace_uuid: &str) -> anyhow::Result<Vec<crate::proto::Task>> {
        let client = self.require_client()?;
        let resp = client
            .list_tasks(crate::proto::ListTasksRequest {
                workspace_uuid: workspace_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().tasks)
    }

    pub async fn get_task(&mut self, workspace_uuid: &str, name: &str) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .get_task(crate::proto::GetTaskRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn add_task(
        &mut self,
        workspace_uuid: &str,
        name: &str,
        command: &str,
        description: Option<&str>,
        depends: &[String],
        cwd: Option<&str>,
    ) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .add_task(crate::proto::AddTaskRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
                command: command.to_string(),
                description: description.map(|s| s.to_string()),
                depends: depends.to_vec(),
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn update_task(
        &mut self,
        workspace_uuid: &str,
        name: &str,
        command: Option<&str>,
        description: Option<&str>,
        depends: Option<&[String]>,
        cwd: Option<&str>,
    ) -> anyhow::Result<crate::proto::Task> {
        let client = self.require_client()?;
        let resp = client
            .update_task(crate::proto::UpdateTaskRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
                command: command.map(|s| s.to_string()),
                description: description.map(|s| s.to_string()),
                depends: depends.unwrap_or(&[]).to_vec(),
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        Ok(resp.into_inner().task.unwrap())
    }

    pub async fn remove_task(&mut self, workspace_uuid: &str, name: &str) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .remove_task(crate::proto::RemoveTaskRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
            })
            .await?;
        Ok(())
    }

    pub async fn run_task(&mut self, workspace_uuid: &str, name: &str, cwd: Option<&str>) -> anyhow::Result<(i32, String)> {
        let client = self.require_client()?;
        let resp = client
            .run_task(crate::proto::RunTaskRequest {
                workspace_uuid: workspace_uuid.to_string(),
                name: name.to_string(),
                cwd: cwd.map(|s| s.to_string()),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.exit_code, r.output))
    }

    // ── User Info ────────────────────────────────────────────────────────

    pub async fn get_user_info(&mut self, uuid: &str) -> anyhow::Result<(String, String)> {
        let client = self.require_client()?;
        let resp = client
            .get_user_info(crate::proto::GetUserInfoRequest {
                uuid: uuid.to_string(),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.uuid, r.username))
    }

    // ── Scrollback ──────────────────────────────────────────────────────

    pub async fn save_pane_scrollback(&mut self, pane_uuid: &str, content: &[u8]) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .save_pane_scrollback(crate::proto::SavePaneScrollbackRequest {
                pane_uuid: pane_uuid.to_string(),
                content: content.to_vec(),
            })
            .await?;
        Ok(())
    }

    pub async fn load_pane_scrollback(&mut self, pane_uuid: &str) -> anyhow::Result<Vec<u8>> {
        let client = self.require_client()?;
        let resp = client
            .load_pane_scrollback(crate::proto::LoadPaneScrollbackRequest {
                pane_uuid: pane_uuid.to_string(),
            })
            .await?;
        Ok(resp.into_inner().content)
    }

    // ── Session State ──────────────────────────────────────────────────

    pub async fn save_session_state(
        &mut self,
        server_uuid: &str,
        focused_ws: i32,
        focused_pane_uuid: Option<&str>,
    ) -> anyhow::Result<()> {
        let client = self.require_client()?;
        client
            .save_session_state(crate::proto::SaveSessionStateRequest {
                server_uuid: server_uuid.to_string(),
                focused_ws,
                focused_pane_uuid: focused_pane_uuid.map(|s| s.to_string()),
            })
            .await?;
        Ok(())
    }

    pub async fn load_session_state(
        &mut self,
        server_uuid: &str,
    ) -> anyhow::Result<(i32, Option<String>)> {
        let client = self.require_client()?;
        let resp = client
            .load_session_state(crate::proto::LoadSessionStateRequest {
                server_uuid: server_uuid.to_string(),
            })
            .await?;
        let r = resp.into_inner();
        Ok((r.focused_ws, r.focused_pane_uuid))
    }

    // ── Workspace Order ────────────────────────────────────────────────

    pub async fn save_workspace_order(
        &mut self,
        server_uuid: &str,
        positions: &[(String, i32)],
    ) -> anyhow::Result<()> {
        let client = self.require_client()?;
        let entries = positions
            .iter()
            .map(|(uuid, pos)| crate::proto::WorkspaceOrderEntry {
                workspace_uuid: uuid.clone(),
                position: *pos,
            })
            .collect();
        client
            .save_workspace_order(crate::proto::SaveWorkspaceOrderRequest {
                server_uuid: server_uuid.to_string(),
                entries,
            })
            .await?;
        Ok(())
    }

    pub async fn load_workspace_order(
        &mut self,
        server_uuid: &str,
    ) -> anyhow::Result<Vec<(String, i32)>> {
        let client = self.require_client()?;
        let resp = client
            .load_workspace_order(crate::proto::LoadWorkspaceOrderRequest {
                server_uuid: server_uuid.to_string(),
            })
            .await?;
        let entries = resp
            .into_inner()
            .entries
            .into_iter()
            .map(|e| (e.workspace_uuid, e.position))
            .collect();
        Ok(entries)
    }
}
