use std::pin::Pin;
use std::sync::Arc;

use futures_util::Stream;
use tokio::sync::{mpsc, Mutex};
use tonic::{transport, Request, Response, Status, Streaming};

use maal_common::proto::maal_service_server::{MaalService, MaalServiceServer};
use maal_common::proto::{
    AddServerRequest, AddServerResponse, ConnectServerRequest, ConnectServerResponse,
    CreatePaneRequest, CreatePaneResponse, CreateWorkspaceRequest, CreateWorkspaceResponse,
    DeletePaneRequest, DeletePaneResponse, DeleteWorkspaceRequest, DeleteWorkspaceResponse,
    GetPaneRequest, GetPaneResponse, GetServerRequest, GetServerResponse,
    GetWorkspaceRequest, GetWorkspaceResponse,
    ListPanesRequest, ListPanesResponse,
    ListServersRequest, ListServersResponse, ListWorkspacesRequest, ListWorkspacesResponse,
    LoadSessionRequest, LoadSessionResponse,
    Pane as ProtoPane, PaneExit, PaneError,
    PaneInput, PaneOutput, PaneStatus as ProtoPaneStatus,
    RemoveServerRequest, RemoveServerResponse,
    SaveSessionRequest, SaveSessionResponse,
    Server as ProtoServer,
    UpdatePaneRequest, UpdatePaneResponse,
    UpdateWorkspaceRequest, UpdateWorkspaceResponse, Workspace as ProtoWorkspace, pane_output,
    PaneAddonCommandsRequest, PaneAddonCommandsResponse,
    RunAddonCommandRequest, RunAddonCommandResponse,
    ListAddonsRequest, ListAddonsResponse,
    AddonCommandDef as ProtoAddonCommandDef,
    AddonCommandParam as ProtoAddonCommandParam,
    AddonInfo as ProtoAddonInfo,
    WorkspaceAddonCommandsRequest, WorkspaceAddonCommandsResponse,
    RunWorkspaceAddonCommandRequest, RunWorkspaceAddonCommandResponse,
    ListWorkspaceAddonsRequest, ListWorkspaceAddonsResponse,
    WorkspaceAddonCommandDef as ProtoWorkspaceAddonCommandDef,
    WorkspaceAddonCommandParam as ProtoWorkspaceAddonCommandParam,
    WorkspaceAddonInfo as ProtoWorkspaceAddonInfo,
    ListDevToolsRequest, ListDevToolsResponse,
    AddDevToolRequest, AddDevToolResponse,
    RemoveDevToolRequest, RemoveDevToolResponse,
    InstallDevToolRequest, InstallDevToolResponse,
    UninstallDevToolRequest, UninstallDevToolResponse,
    ListDevToolVersionsRequest, ListDevToolVersionsResponse,
    DevTool as ProtoDevTool,
    ListEnvVarsRequest, ListEnvVarsResponse,
    GetEnvVarRequest, GetEnvVarResponse,
    SetEnvVarRequest, SetEnvVarResponse,
    RemoveEnvVarRequest, RemoveEnvVarResponse,
    ResolveEnvRequest, ResolveEnvResponse,
    EnvVar as ProtoEnvVar,
    ListTasksRequest, ListTasksResponse,
    GetTaskRequest, GetTaskResponse,
    AddTaskRequest, AddTaskResponse,
    UpdateTaskRequest, UpdateTaskResponse,
    RemoveTaskRequest, RemoveTaskResponse,
    RunTaskRequest, RunTaskResponse,
    Task as ProtoTask,
    PushNotificationRequest, PushNotificationResponse,
    ListNotificationsRequest, ListNotificationsResponse,
    ReadNotificationRequest, ReadNotificationResponse,
    MarkNotificationReadRequest, MarkNotificationReadResponse,
    RemoveNotificationRequest, RemoveNotificationResponse,
    Notification as ProtoNotification,
    GetUserInfoRequest, GetUserInfoResponse,
    SaveTerminalSnapshotRequest, SaveTerminalSnapshotResponse,
    ListTerminalSnapshotsRequest, ListTerminalSnapshotsResponse,
    InjectTerminalSnapshotRequest, InjectTerminalSnapshotResponse,
    DeleteTerminalSnapshotRequest, DeleteTerminalSnapshotResponse,
    AutoSaveTerminalSnapshotRequest, AutoSaveTerminalSnapshotResponse,
    TerminalSnapshot as ProtoTerminalSnapshot,
};
use maal_common::types::{self, Pane, Server, ServerStatus, Workspace};

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::notification_manager::NotificationManager;
use crate::pty_mux::{self, AsyncPty, PtyMux, PtyHandle};
use crate::snapshot_manager::SnapshotManager;
use crate::workspace_addon_manager::WorkspaceAddonManager;

pub struct MaalServiceImpl {
    db: Arc<Mutex<Database>>,
    pty_mux: Arc<Mutex<PtyMux>>,
    addon_manager: Arc<Mutex<AddonManager>>,
    workspace_addon_manager: Arc<Mutex<WorkspaceAddonManager>>,
    notification_manager: Arc<Mutex<NotificationManager>>,
    snapshot_manager: Arc<Mutex<SnapshotManager>>,
}

impl MaalServiceImpl {
    pub fn new(
        db: Arc<Mutex<Database>>,
        pty_mux: Arc<Mutex<PtyMux>>,
        addon_manager: Arc<Mutex<AddonManager>>,
        workspace_addon_manager: Arc<Mutex<WorkspaceAddonManager>>,
        notification_manager: Arc<Mutex<NotificationManager>>,
        snapshot_manager: Arc<Mutex<SnapshotManager>>,
    ) -> Self {
        Self {
            db,
            pty_mux,
            addon_manager,
            workspace_addon_manager,
            notification_manager,
            snapshot_manager,
        }
    }
}

#[tonic::async_trait]
impl MaalService for MaalServiceImpl {
    // ── Servers ──────────────────────────────────────────────────────────

    async fn list_servers(
        &self,
        _request: Request<ListServersRequest>,
    ) -> Result<Response<ListServersResponse>, Status> {
        let db = self.db.lock().await;
        let servers = db.list_servers().await.map_err(internal_err)?;
        let proto_servers = servers.into_iter().map(server_to_proto).collect();
        Ok(Response::new(ListServersResponse {
            servers: proto_servers,
        }))
    }

    async fn add_server(
        &self,
        request: Request<AddServerRequest>,
    ) -> Result<Response<AddServerResponse>, Status> {
        let req = request.into_inner();
        let server = if req.is_local {
            Server::new_local()
        } else {
            Server::new_remote(req.name, req.host, req.port as u16)
        };

        let db = self.db.lock().await;
        db.upsert_server(&server).await.map_err(internal_err)?;
        Ok(Response::new(AddServerResponse {
            server: Some(server_to_proto(server)),
        }))
    }

    async fn get_server(
        &self,
        request: Request<GetServerRequest>,
    ) -> Result<Response<GetServerResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let server = db
            .get_server(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("server not found"))?;
        Ok(Response::new(GetServerResponse {
            server: Some(server_to_proto(server)),
        }))
    }

    async fn remove_server(
        &self,
        request: Request<RemoveServerRequest>,
    ) -> Result<Response<RemoveServerResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.delete_server(&req.uuid).await.map_err(internal_err)?;
        Ok(Response::new(RemoveServerResponse {}))
    }

    async fn connect_server(
        &self,
        request: Request<ConnectServerRequest>,
    ) -> Result<Response<ConnectServerResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let mut server = db
            .get_server(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("server not found"))?;

        server.status = ServerStatus::Connected;
        server.updated_at = chrono::Utc::now().to_rfc3339();
        db.upsert_server(&server).await.map_err(internal_err)?;

        Ok(Response::new(ConnectServerResponse {
            server: Some(server_to_proto(server)),
        }))
    }

    // ── Workspaces ───────────────────────────────────────────────────────

    async fn list_workspaces(
        &self,
        request: Request<ListWorkspacesRequest>,
    ) -> Result<Response<ListWorkspacesResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let workspaces = db
            .list_workspaces(&req.server_uuid)
            .await
            .map_err(internal_err)?;
        let proto_workspaces = workspaces.into_iter().map(workspace_to_proto).collect();
        Ok(Response::new(ListWorkspacesResponse {
            workspaces: proto_workspaces,
        }))
    }

    async fn create_workspace(
        &self,
        request: Request<CreateWorkspaceRequest>,
    ) -> Result<Response<CreateWorkspaceResponse>, Status> {
        let req = request.into_inner();
        let mut ws = Workspace::new(req.server_uuid, req.name);
        ws.cwd = req.cwd;
        ws.icon = req.icon;

        let db = self.db.lock().await;
        let existing = db.list_workspaces(&ws.server_uuid).await.map_err(internal_err)?;
        ws.position = existing.len() as u32;

        db.upsert_workspace(&ws).await.map_err(internal_err)?;
        Ok(Response::new(CreateWorkspaceResponse {
            workspace: Some(workspace_to_proto(ws)),
        }))
    }

    async fn get_workspace(
        &self,
        request: Request<GetWorkspaceRequest>,
    ) -> Result<Response<GetWorkspaceResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let ws = db
            .get_workspace(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;
        Ok(Response::new(GetWorkspaceResponse {
            workspace: Some(workspace_to_proto(ws)),
        }))
    }

    async fn update_workspace(
        &self,
        request: Request<UpdateWorkspaceRequest>,
    ) -> Result<Response<UpdateWorkspaceResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let mut ws = db
            .get_workspace(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;

        if let Some(name) = req.name {
            ws.name = name;
        }
        if req.cwd.is_some() {
            ws.cwd = req.cwd;
        }
        if req.icon.is_some() {
            ws.icon = req.icon;
        }
        ws.updated_at = chrono::Utc::now().to_rfc3339();

        db.upsert_workspace(&ws).await.map_err(internal_err)?;
        Ok(Response::new(UpdateWorkspaceResponse {
            workspace: Some(workspace_to_proto(ws)),
        }))
    }

    async fn delete_workspace(
        &self,
        request: Request<DeleteWorkspaceRequest>,
    ) -> Result<Response<DeleteWorkspaceResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.delete_workspace(&req.uuid)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(DeleteWorkspaceResponse {}))
    }

    // ── Panes ────────────────────────────────────────────────────────────

    async fn list_panes(
        &self,
        request: Request<ListPanesRequest>,
    ) -> Result<Response<ListPanesResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let panes = db
            .list_panes(&req.workspace_uuid)
            .await
            .map_err(internal_err)?;
        let proto_panes = panes.into_iter().map(pane_to_proto).collect();
        Ok(Response::new(ListPanesResponse {
            panes: proto_panes,
        }))
    }

    async fn create_pane(
        &self,
        request: Request<CreatePaneRequest>,
    ) -> Result<Response<CreatePaneResponse>, Status> {
        let req = request.into_inner();
        let mut pane = Pane::new(req.workspace_uuid, req.kind, req.name);
        pane.icon = req.icon;
        pane.description = req.description;
        pane.cwd = req.cwd;
        pane.width = req.width;
        pane.height = req.height;
        pane.tile_index = req.tile_index.unwrap_or(0);
        pane.pane_index = req.pane_index.unwrap_or(0);
        pane.position = req.position.unwrap_or(0);
        if let Some(extra_str) = req.extra {
            if let Ok(extra_val) = serde_json::from_str(&extra_str) {
                pane.extra = extra_val;
            }
        }

        let db = self.db.lock().await;
        let existing = db
            .list_panes(&pane.workspace_uuid)
            .await
            .map_err(internal_err)?;
        if pane.tile_index == 0 && pane.pane_index == 0 && pane.position == 0 {
            pane.tile_index = existing.len() as u32;
            pane.pane_index = 0;
            pane.position = existing.len() as u32;
        }

        db.upsert_pane(&pane).await.map_err(internal_err)?;
        Ok(Response::new(CreatePaneResponse {
            pane: Some(pane_to_proto(pane)),
        }))
    }

    async fn get_pane(
        &self,
        request: Request<GetPaneRequest>,
    ) -> Result<Response<GetPaneResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let pane = db
            .get_pane(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;
        Ok(Response::new(GetPaneResponse {
            pane: Some(pane_to_proto(pane)),
        }))
    }

    async fn update_pane(
        &self,
        request: Request<UpdatePaneRequest>,
    ) -> Result<Response<UpdatePaneResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let mut pane = db
            .get_pane(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        if let Some(name) = req.name {
            pane.name = name;
        }
        if req.icon.is_some() {
            pane.icon = req.icon;
        }
        if req.description.is_some() {
            pane.description = req.description;
        }
        if req.cwd.is_some() {
            pane.cwd = req.cwd;
        }
        if let Some(status) = req.status {
            pane.status = match status.as_str() {
                "running" => types::PaneStatus::Running,
                "error" => types::PaneStatus::Error,
                "exited" => types::PaneStatus::Exited,
                _ => types::PaneStatus::Idle,
            };
        }
        if let Some(w) = req.width {
            pane.width = Some(w);
        }
        if let Some(h) = req.height {
            pane.height = Some(h);
        }
        if let Some(p) = req.position {
            pane.position = p;
        }
        if let Some(t) = req.tile_index {
            pane.tile_index = t;
        }
        if let Some(p) = req.pane_index {
            pane.pane_index = p;
        }
        if let Some(extra_str) = req.extra {
            if let Ok(extra) = serde_json::from_str(&extra_str) {
                pane.extra = extra;
            }
        }
        pane.updated_at = chrono::Utc::now().to_rfc3339();

        db.upsert_pane(&pane).await.map_err(internal_err)?;
        Ok(Response::new(UpdatePaneResponse {
            pane: Some(pane_to_proto(pane)),
        }))
    }

    async fn delete_pane(
        &self,
        request: Request<DeletePaneRequest>,
    ) -> Result<Response<DeletePaneResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.delete_pane(&req.uuid).await.map_err(internal_err)?;
        Ok(Response::new(DeletePaneResponse {}))
    }

    // ── PTY Stream (bidirectional) ───────────────────────────────────────

    type StreamPaneStream = Pin<
        Box<dyn Stream<Item = Result<PaneOutput, Status>> + Send>,
    >;

    async fn stream_pane(
        &self,
        request: Request<Streaming<PaneInput>>,
    ) -> Result<Response<Self::StreamPaneStream>, Status> {
        let mut input_stream = request.into_inner();
        let (output_tx, output_rx) = mpsc::channel::<Result<PaneOutput, Status>>(64);

        let pty_mux = self.pty_mux.clone();
        let snapshot_manager = self.snapshot_manager.clone();

        // Spawn a task to handle the bidirectional PTY stream
        tokio::spawn(async move {
            let mut handle: Option<PtyHandle> = None;
            let mut async_pty: Option<AsyncPty> = None;
            let mut pty_output_buf = [0u8; 8192];

            loop {
                tokio::select! {
                    // Read from client input stream
                    msg = input_stream.message() => {
                        match msg {
                            Ok(Some(input)) => {
                                if let Some(pane_init) = input.data {
                                    match pane_init {
                                        maal_common::proto::pane_input::Data::Init(init) => {
                                            // Spawn a new PTY
                                            let pane_uuid = &input.pane_uuid;
                                            let cwd = init.cwd.as_deref();
                                            let cols = 80u16;
                                            let rows = 24u16;

                                            // Resolve env (placeholder - WASM addon will handle mise env in future)
                                            let env_vars = std::collections::HashMap::new();

                                            // Create parser for this pane
                                            {
                                                let mut mgr = snapshot_manager.lock().await;
                                                mgr.create_parser(pane_uuid, cols, rows);
                                            }

                                            let spawn_result = {
                                                let mut mux = pty_mux.lock().await;
                                                mux.spawn_pane(
                                                    "grpc",
                                                    pane_uuid,
                                                    cwd,
                                                    cols,
                                                    rows,
                                                    &env_vars,
                                                )
                                            };

                                            match spawn_result {
                                                Ok(h) => {
                                                    // Send status message
                                                    let shell = std::env::var("SHELL")
                                                        .unwrap_or_else(|_| "/bin/zsh".to_string());
                                                    let shell_name = std::path::Path::new(&shell)
                                                        .file_name()
                                                        .and_then(|n| n.to_str())
                                                        .unwrap_or("sh")
                                                        .to_string();

                                                    let _ = output_tx.send(Ok(PaneOutput {
                                                        pane_uuid: h.pane_uuid().to_string(),
                                                        data: Some(pane_output::Data::Status(
                                                            ProtoPaneStatus {
                                                                shell: shell_name,
                                                            },
                                                        )),
                                                    })).await;

                                                    // Create async PTY wrapper
                                                    match AsyncPty::new(h.master_fd) {
                                                        Ok(aptx) => {
                                                            async_pty = Some(aptx);
                                                            handle = Some(h);
                                                        }
                                                        Err(e) => {
                                                            let _ = output_tx.send(Err(
                                                                Status::internal(format!(
                                                                    "AsyncFd failed: {e}"
                                                                ))
                                                            )).await;
                                                            break;
                                                        }
                                                    }
                                                }
                                                Err(e) => {
                                                    let _ = output_tx.send(Err(
                                                        Status::internal(e)
                                                    )).await;
                                                    break;
                                                }
                                            }
                                        }
                                        maal_common::proto::pane_input::Data::Input(data) => {
                                            if let Some(ref h) = handle {
                                                let fd = h.master_fd;
                                                if let Err(e) = pty_mux::write_all_fd(fd, &data) {
                                                    let _ = output_tx.send(Err(
                                                        Status::internal(format!("write failed: {e}"))
                                                    )).await;
                                                    break;
                                                }
                                            }
                                        }
                                        maal_common::proto::pane_input::Data::Resize(resize) => {
                                            if let Some(ref h) = handle {
                                                let mut mux = pty_mux.lock().await;
                                                let _ = mux.resize_pane(
                                                    &h.session_id,
                                                    &h.pane_id,
                                                    resize.cols as u16,
                                                    resize.rows as u16,
                                                    resize.width_px as u16,
                                                    resize.height_px as u16,
                                                );

                                                // Update parser size
                                                let mut mgr = snapshot_manager.lock().await;
                                                mgr.create_parser(
                                                    &h.pane_id,
                                                    resize.cols as u16,
                                                    resize.rows as u16,
                                                );
                                            }
                                        }
                                        maal_common::proto::pane_input::Data::Focus(_) => {
                                            // Focus is a no-op on the server side
                                        }
                                    }
                                }
                            }
                            Ok(None) => {
                                // Client closed the stream
                                break;
                            }
                            Err(e) => {
                                tracing::warn!("PTY input stream error: {e}");
                                break;
                            }
                        }
                    }

                    // Read from PTY output
                    result = async_read_pty(&async_pty, &mut pty_output_buf) => {
                        match result {
                            Some(Ok(0)) => {
                                // EOF — child process exited
                                if let Some(ref h) = handle {
                                    let exit_code = pty_mux::reap_child_nonblocking(h.child_pid)
                                        .unwrap_or(0);
                                    let _ = output_tx.send(Ok(PaneOutput {
                                        pane_uuid: h.pane_uuid().to_string(),
                                        data: Some(pane_output::Data::Exit(PaneExit {
                                            code: exit_code,
                                        })),
                                    })).await;
                                }
                                break;
                            }
                            Some(Ok(n)) => {
                                let data = pty_output_buf[..n].to_vec();
                                if let Some(ref h) = handle {
                                    // Feed output to snapshot manager
                                    {
                                        let mut mgr = snapshot_manager.lock().await;
                                        mgr.feed_output(&h.pane_id, &data);
                                    }

                                    let _ = output_tx.send(Ok(PaneOutput {
                                        pane_uuid: h.pane_uuid().to_string(),
                                        data: Some(pane_output::Data::Output(data)),
                                    })).await;
                                }
                            }
                            Some(Err(e)) => {
                                tracing::warn!("PTY read error: {e}");
                                if let Some(ref h) = handle {
                                    let _ = output_tx.send(Ok(PaneOutput {
                                        pane_uuid: h.pane_uuid().to_string(),
                                        data: Some(pane_output::Data::Error(PaneError {
                                            message: e.to_string(),
                                        })),
                                    })).await;
                                }
                                break;
                            }
                            None => {
                                // No async PTY yet, small delay
                                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                            }
                        }
                    }
                }
            }

            // Cleanup: detach PTY and remove parser
            if let Some(h) = handle {
                {
                    let mut mgr = snapshot_manager.lock().await;
                    mgr.remove_parser(&h.pane_id);
                }
                let mut mux = pty_mux.lock().await;
                mux.detach_pane(&h.session_id, &h.pane_id);
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(output_rx);
        Ok(Response::new(Box::pin(stream)))
    }

    // ── Session ──────────────────────────────────────────────────────────

    async fn save_session(
        &self,
        request: Request<SaveSessionRequest>,
    ) -> Result<Response<SaveSessionResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.save_session(&req.server_uuid, &req.data)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(SaveSessionResponse {}))
    }

    async fn load_session(
        &self,
        request: Request<LoadSessionRequest>,
    ) -> Result<Response<LoadSessionResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let data = db
            .load_session(&req.server_uuid)
            .await
            .map_err(internal_err)?
            .unwrap_or_else(|| "{}".to_string());
        Ok(Response::new(LoadSessionResponse { data }))
    }

    // ── Addons ────────────────────────────────────────────────────────────

    async fn pane_addon_commands(
        &self,
        request: Request<PaneAddonCommandsRequest>,
    ) -> Result<Response<PaneAddonCommandsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let pane = db
            .get_pane(&req.pane_uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        let addon_mgr = self.addon_manager.lock().await;
        let commands = addon_mgr.get_commands_for_kind(&pane.kind);

        let proto_commands: Vec<ProtoAddonCommandDef> = commands
            .into_iter()
            .map(|c| ProtoAddonCommandDef {
                name: c.name,
                description: c.description,
                parameters: c
                    .parameters
                    .into_iter()
                    .map(|(name, p)| ProtoAddonCommandParam {
                        name,
                        r#type: p.param_type,
                        description: p.description,
                        optional: p.optional,
                    })
                    .collect(),
                addon_name: c.addon_name,
            })
            .collect();

        Ok(Response::new(PaneAddonCommandsResponse {
            commands: proto_commands,
        }))
    }

    async fn run_addon_command(
        &self,
        request: Request<RunAddonCommandRequest>,
    ) -> Result<Response<RunAddonCommandResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let pane = db
            .get_pane(&req.pane_uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        let workspace = db
            .get_workspace(&pane.workspace_uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;

        let params: serde_json::Value = serde_json::from_str(&req.params)
            .map_err(|e| Status::invalid_argument(format!("invalid params JSON: {}", e)))?;

        let mut addon_mgr = self.addon_manager.lock().await;
        let result = addon_mgr
            .execute_command(&pane, &workspace, &req.command, params)
            .map_err(internal_err)?;

        Ok(Response::new(RunAddonCommandResponse {
            success: result.success,
            data: serde_json::to_string(&result.data).unwrap_or_default(),
            error: result.error,
        }))
    }

    async fn list_addons(
        &self,
        _request: Request<ListAddonsRequest>,
    ) -> Result<Response<ListAddonsResponse>, Status> {
        let addon_mgr = self.addon_manager.lock().await;
        let addons = addon_mgr.list_addons();

        let proto_addons: Vec<ProtoAddonInfo> = addons
            .into_iter()
            .map(|a| ProtoAddonInfo {
                name: a.manifest.name,
                version: a.manifest.version,
                description: a.manifest.description,
                author: a.manifest.author,
                pane_kinds: a.manifest.pane_kinds,
                loaded: a.loaded,
                error: a.error,
            })
            .collect();

        Ok(Response::new(ListAddonsResponse {
            addons: proto_addons,
        }))
    }

    // ── Workspace Addons ─────────────────────────────────────────────────

    async fn workspace_addon_commands(
        &self,
        request: Request<WorkspaceAddonCommandsRequest>,
    ) -> Result<Response<WorkspaceAddonCommandsResponse>, Status> {
        let req = request.into_inner();
        let ws_addon_mgr = self.workspace_addon_manager.lock().await;
        let commands = ws_addon_mgr.get_all_commands();

        let proto_commands: Vec<ProtoWorkspaceAddonCommandDef> = commands
            .into_iter()
            .map(|c| ProtoWorkspaceAddonCommandDef {
                name: c.name,
                description: c.description,
                parameters: c
                    .parameters
                    .into_iter()
                    .map(|(name, p)| ProtoWorkspaceAddonCommandParam {
                        name,
                        r#type: p.param_type,
                        description: p.description,
                        optional: p.optional,
                    })
                    .collect(),
                addon_name: c.addon_name,
            })
            .collect();

        Ok(Response::new(WorkspaceAddonCommandsResponse {
            commands: proto_commands,
        }))
    }

    async fn run_workspace_addon_command(
        &self,
        request: Request<RunWorkspaceAddonCommandRequest>,
    ) -> Result<Response<RunWorkspaceAddonCommandResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;

        let workspace = db
            .get_workspace(&req.workspace_uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;

        let panes = db
            .list_panes(&req.workspace_uuid)
            .await
            .map_err(internal_err)?;

        let params: serde_json::Value = serde_json::from_str(&req.params)
            .map_err(|e| Status::invalid_argument(format!("invalid params JSON: {}", e)))?;

        let mut ws_addon_mgr = self.workspace_addon_manager.lock().await;
        let result = ws_addon_mgr
            .execute_command(&workspace, &panes, &req.command, params)
            .map_err(internal_err)?;

        Ok(Response::new(RunWorkspaceAddonCommandResponse {
            success: result.success,
            data: serde_json::to_string(&result.data).unwrap_or_default(),
            error: result.error,
        }))
    }

    async fn list_workspace_addons(
        &self,
        _request: Request<ListWorkspaceAddonsRequest>,
    ) -> Result<Response<ListWorkspaceAddonsResponse>, Status> {
        let ws_addon_mgr = self.workspace_addon_manager.lock().await;
        let addons = ws_addon_mgr.list_addons();

        let proto_addons: Vec<ProtoWorkspaceAddonInfo> = addons
            .into_iter()
            .map(|a| ProtoWorkspaceAddonInfo {
                name: a.manifest.name,
                version: a.manifest.version,
                description: a.manifest.description,
                author: a.manifest.author,
                loaded: a.loaded,
                error: a.error,
            })
            .collect();

        Ok(Response::new(ListWorkspaceAddonsResponse {
            addons: proto_addons,
        }))
    }

    // ── Notifications ─────────────────────────────────────────────────────

    async fn push_notification(
        &self,
        request: Request<PushNotificationRequest>,
    ) -> Result<Response<PushNotificationResponse>, Status> {
        let req = request.into_inner();
        let mut mgr = self.notification_manager.lock().await;
        let notification = mgr.push(
            &req.title,
            &req.body,
            &req.level,
            &req.source,
            &req.scope_type,
            req.scope_uuid.as_deref(),
        );
        Ok(Response::new(PushNotificationResponse {
            notification: Some(notification_to_proto(notification)),
        }))
    }

    async fn list_notifications(
        &self,
        request: Request<ListNotificationsRequest>,
    ) -> Result<Response<ListNotificationsResponse>, Status> {
        let req = request.into_inner();
        let mgr = self.notification_manager.lock().await;
        let notifications = mgr.list(
            req.scope_type.as_deref(),
            req.scope_uuid.as_deref(),
            req.unread_only,
        );
        let items = notifications.into_iter().map(|n| notification_to_proto(n.clone())).collect();
        Ok(Response::new(ListNotificationsResponse { notifications: items }))
    }

    async fn read_notification(
        &self,
        request: Request<ReadNotificationRequest>,
    ) -> Result<Response<ReadNotificationResponse>, Status> {
        let req = request.into_inner();
        let mgr = self.notification_manager.lock().await;
        let notification = mgr.get(&req.id)
            .cloned()
            .ok_or_else(|| Status::not_found("notification not found"))?;
        Ok(Response::new(ReadNotificationResponse {
            notification: Some(notification_to_proto(notification)),
        }))
    }

    async fn mark_notification_read(
        &self,
        request: Request<MarkNotificationReadRequest>,
    ) -> Result<Response<MarkNotificationReadResponse>, Status> {
        let req = request.into_inner();
        let mut mgr = self.notification_manager.lock().await;
        mgr.mark_read(&req.id).map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(MarkNotificationReadResponse {}))
    }

    async fn remove_notification(
        &self,
        request: Request<RemoveNotificationRequest>,
    ) -> Result<Response<RemoveNotificationResponse>, Status> {
        let req = request.into_inner();
        let mut mgr = self.notification_manager.lock().await;
        mgr.remove(&req.id).map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveNotificationResponse {}))
    }

    // ── Dev Tools ────────────────────────────────────────────────────────

    async fn list_dev_tools(
        &self,
        request: Request<ListDevToolsRequest>,
    ) -> Result<Response<ListDevToolsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tools = db.list_dev_tools(&req.workspace_uuid)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        let proto_tools: Vec<ProtoDevTool> = tools
            .into_iter()
            .map(|t| ProtoDevTool {
                name: t.name,
                version: t.version,
                installed: t.installed,
                latest: None,
                source: t.source,
            })
            .collect();

        Ok(Response::new(ListDevToolsResponse { tools: proto_tools }))
    }

    async fn add_dev_tool(
        &self,
        request: Request<AddDevToolRequest>,
    ) -> Result<Response<AddDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tool = db.add_dev_tool(
            &req.workspace_uuid,
            &req.name,
            req.version.as_deref().unwrap_or("latest"),
            false,
            "mise",
        )
        .await
        .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(AddDevToolResponse {
            tool: Some(ProtoDevTool {
                name: tool.name,
                version: tool.version,
                installed: tool.installed,
                latest: None,
                source: tool.source,
            }),
        }))
    }

    async fn remove_dev_tool(
        &self,
        request: Request<RemoveDevToolRequest>,
    ) -> Result<Response<RemoveDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_dev_tool(&req.workspace_uuid, &req.name)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveDevToolResponse {}))
    }

    async fn install_dev_tool(
        &self,
        request: Request<InstallDevToolRequest>,
    ) -> Result<Response<InstallDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.update_dev_tool(&req.workspace_uuid, &req.name, None, Some(true))
            .await
            .map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(InstallDevToolResponse {}))
    }

    async fn uninstall_dev_tool(
        &self,
        request: Request<UninstallDevToolRequest>,
    ) -> Result<Response<UninstallDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.update_dev_tool(&req.workspace_uuid, &req.name, None, Some(false))
            .await
            .map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(UninstallDevToolResponse {}))
    }

    async fn list_dev_tool_versions(
        &self,
        request: Request<ListDevToolVersionsRequest>,
    ) -> Result<Response<ListDevToolVersionsResponse>, Status> {
        let _req = request.into_inner();
        // TODO: Integrate with mise to get actual versions
        Ok(Response::new(ListDevToolVersionsResponse {
            versions: vec!["latest".to_string()],
        }))
    }

    // ── Environment Variables ────────────────────────────────────────────

    async fn list_env_vars(
        &self,
        request: Request<ListEnvVarsRequest>,
    ) -> Result<Response<ListEnvVarsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let vars = db.list_env_vars(&req.workspace_uuid)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        let proto_vars: Vec<ProtoEnvVar> = vars
            .into_iter()
            .map(|v| ProtoEnvVar {
                key: v.key,
                value: v.value,
            })
            .collect();

        Ok(Response::new(ListEnvVarsResponse { vars: proto_vars }))
    }

    async fn get_env_var(
        &self,
        request: Request<GetEnvVarRequest>,
    ) -> Result<Response<GetEnvVarResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let var = db.get_env_var(&req.workspace_uuid, &req.key)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        match var {
            Some(v) => Ok(Response::new(GetEnvVarResponse {
                var: Some(ProtoEnvVar {
                    key: v.key,
                    value: v.value,
                }),
            })),
            None => Err(Status::not_found("env var not found")),
        }
    }

    async fn set_env_var(
        &self,
        request: Request<SetEnvVarRequest>,
    ) -> Result<Response<SetEnvVarResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let var = db.set_env_var(&req.workspace_uuid, &req.key, &req.value)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(SetEnvVarResponse {
            var: Some(ProtoEnvVar {
                key: var.key,
                value: var.value,
            }),
        }))
    }

    async fn remove_env_var(
        &self,
        request: Request<RemoveEnvVarRequest>,
    ) -> Result<Response<RemoveEnvVarResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_env_var(&req.workspace_uuid, &req.key)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveEnvVarResponse {}))
    }

    async fn resolve_env(
        &self,
        request: Request<ResolveEnvRequest>,
    ) -> Result<Response<ResolveEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let vars = db.list_env_vars(&req.workspace_uuid)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        let env_map: std::collections::HashMap<String, String> = vars
            .into_iter()
            .map(|v| (v.key, v.value))
            .collect();

        Ok(Response::new(ResolveEnvResponse { vars: env_map }))
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    async fn list_tasks(
        &self,
        request: Request<ListTasksRequest>,
    ) -> Result<Response<ListTasksResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tasks = db.list_tasks(&req.workspace_uuid)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        let proto_tasks: Vec<ProtoTask> = tasks
            .into_iter()
            .map(|t| ProtoTask {
                name: t.name,
                command: t.command,
                description: Some(t.description),
                depends: t.depends,
                cwd: t.cwd,
            })
            .collect();

        Ok(Response::new(ListTasksResponse { tasks: proto_tasks }))
    }

    async fn get_task(
        &self,
        request: Request<GetTaskRequest>,
    ) -> Result<Response<GetTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let task = db.get_task(&req.workspace_uuid, &req.name)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        match task {
            Some(t) => Ok(Response::new(GetTaskResponse {
                task: Some(ProtoTask {
                    name: t.name,
                    command: t.command,
                    description: Some(t.description),
                    depends: t.depends,
                    cwd: t.cwd,
                }),
            })),
            None => Err(Status::not_found("task not found")),
        }
    }

    async fn add_task(
        &self,
        request: Request<AddTaskRequest>,
    ) -> Result<Response<AddTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let task = db.add_task(
            &req.workspace_uuid,
            &req.name,
            &req.command,
            req.description.as_deref().unwrap_or(""),
            &req.depends,
            req.cwd.as_deref(),
        )
        .await
        .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(AddTaskResponse {
            task: Some(ProtoTask {
                name: task.name,
                command: task.command,
                description: Some(task.description),
                depends: task.depends,
                cwd: task.cwd,
            }),
        }))
    }

    async fn update_task(
        &self,
        request: Request<UpdateTaskRequest>,
    ) -> Result<Response<UpdateTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let depends = if req.depends.is_empty() { None } else { Some(req.depends.as_slice()) };
        db.update_task(
            &req.workspace_uuid,
            &req.name,
            req.command.as_deref(),
            req.description.as_deref(),
            depends,
            req.cwd.as_deref(),
        )
        .await
        .map_err(|e| Status::internal(e.to_string()))?;

        let task = db.get_task(&req.workspace_uuid, &req.name)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        match task {
            Some(t) => Ok(Response::new(UpdateTaskResponse {
                task: Some(ProtoTask {
                    name: t.name,
                    command: t.command,
                    description: Some(t.description),
                    depends: t.depends,
                    cwd: t.cwd,
                }),
            })),
            None => Err(Status::not_found("task not found")),
        }
    }

    async fn remove_task(
        &self,
        request: Request<RemoveTaskRequest>,
    ) -> Result<Response<RemoveTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_task(&req.workspace_uuid, &req.name)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveTaskResponse {}))
    }

    async fn run_task(
        &self,
        request: Request<RunTaskRequest>,
    ) -> Result<Response<RunTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let task = db.get_task(&req.workspace_uuid, &req.name)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        match task {
            Some(t) => {
                drop(db);

                let cwd = req.cwd
                    .or(t.cwd)
                    .unwrap_or_else(|| std::env::current_dir().unwrap().to_string_lossy().to_string());

                let output = std::process::Command::new("sh")
                    .arg("-c")
                    .arg(&t.command)
                    .current_dir(&cwd)
                    .output()
                    .map_err(|e| Status::internal(e.to_string()))?;

                Ok(Response::new(RunTaskResponse {
                    exit_code: output.status.code().unwrap_or(-1),
                    output: String::from_utf8_lossy(&output.stdout).to_string()
                        + &String::from_utf8_lossy(&output.stderr),
                }))
            }
            None => Err(Status::not_found("task not found")),
        }
    }

    // ── User Info ─────────────────────────────────────────────────────────

    async fn get_user_info(
        &self,
        request: Request<GetUserInfoRequest>,
    ) -> Result<Response<GetUserInfoResponse>, Status> {
        let req = request.into_inner();
        
        let home = dirs::home_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join(".maal");
        
        let manager = crate::users::UserManager::new(&home)
            .map_err(internal_err)?;
        
        let user = manager.get_user(&req.uuid)
            .ok_or_else(|| Status::not_found("user not found"))?;
        
        Ok(Response::new(GetUserInfoResponse {
            uuid: user.uuid.clone(),
            username: user.username.clone(),
        }))
    }

    // ── Terminal Snapshots ────────────────────────────────────────────────

    async fn save_terminal_snapshot(
        &self,
        request: Request<SaveTerminalSnapshotRequest>,
    ) -> Result<Response<SaveTerminalSnapshotResponse>, Status> {
        let req = request.into_inner();
        let db_lock = self.db.lock().await;

        let pane = db_lock
            .get_pane(&req.pane_uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        let snapshot_data = {
            let mgr = self.snapshot_manager.lock().await;
            mgr.get_snapshot(&req.pane_uuid)
                .ok_or_else(|| Status::internal("no snapshot data for pane"))?
        };

        let now = chrono::Utc::now();
        let name = req.name.unwrap_or_else(|| format!("snapshot-{}", now.format("%Y%m%d-%H%M%S")));

        let compressed_screen = zstd::encode_all(snapshot_data.screen_content.as_bytes(), 3)
            .map_err(internal_err)?;
        let empty_scrollback: &[u8] = b"";
        let compressed_scrollback = zstd::encode_all(empty_scrollback, 3)
            .map_err(internal_err)?;

        let snapshot = db_lock
            .save_terminal_snapshot(
                &req.pane_uuid,
                &pane.workspace_uuid,
                &name,
                &compressed_screen,
                &compressed_scrollback,
                snapshot_data.cursor_row,
                snapshot_data.cursor_col,
                true,
                snapshot_data.cols,
                snapshot_data.rows,
                None,
                &std::collections::HashMap::new(),
            )
            .await
            .map_err(internal_err)?;

        let created_at = chrono::DateTime::parse_from_rfc3339(&snapshot.created_at)
            .map(|dt| dt.timestamp())
            .unwrap_or(0);

        Ok(Response::new(SaveTerminalSnapshotResponse {
            snapshot: Some(ProtoTerminalSnapshot {
                uuid: snapshot.uuid,
                pane_uuid: snapshot.pane_uuid,
                workspace_uuid: snapshot.workspace_uuid,
                name: snapshot.name,
                created_at,
                cols: snapshot.cols as i32,
                rows: snapshot.rows as i32,
                cursor_row: snapshot.cursor_row as i32,
                cursor_col: snapshot.cursor_col as i32,
                cursor_visible: snapshot.cursor_visible,
                cwd: snapshot.cwd,
            }),
        }))
    }

    async fn list_terminal_snapshots(
        &self,
        request: Request<ListTerminalSnapshotsRequest>,
    ) -> Result<Response<ListTerminalSnapshotsResponse>, Status> {
        let req = request.into_inner();
        let db_lock = self.db.lock().await;
        let snapshots = db_lock
            .list_terminal_snapshots(req.pane_uuid.as_deref(), &req.workspace_uuid)
            .await
            .map_err(internal_err)?;

        let proto_snapshots: Vec<ProtoTerminalSnapshot> = snapshots
            .into_iter()
            .map(|s| {
                let created_at = chrono::DateTime::parse_from_rfc3339(&s.created_at)
                    .map(|dt| dt.timestamp())
                    .unwrap_or(0);
                maal_common::proto::TerminalSnapshot {
                    uuid: s.uuid,
                    pane_uuid: s.pane_uuid,
                    workspace_uuid: s.workspace_uuid,
                    name: s.name,
                    created_at,
                    cols: s.cols as i32,
                    rows: s.rows as i32,
                    cursor_row: s.cursor_row as i32,
                    cursor_col: s.cursor_col as i32,
                    cursor_visible: s.cursor_visible,
                    cwd: s.cwd,
                }
            })
            .collect();

        Ok(Response::new(ListTerminalSnapshotsResponse {
            snapshots: proto_snapshots,
        }))
    }

    async fn inject_terminal_snapshot(
        &self,
        request: Request<InjectTerminalSnapshotRequest>,
    ) -> Result<Response<InjectTerminalSnapshotResponse>, Status> {
        let req = request.into_inner();
        let db_lock = self.db.lock().await;

        let snapshot = db_lock
            .get_terminal_snapshot(&req.snapshot_uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("snapshot not found"))?;

        // Decompress data
        let screen_data = zstd::decode_all(&snapshot.screen_data[..])
            .map_err(internal_err)?;
        let scrollback_data = zstd::decode_all(&snapshot.scrollback_data[..])
            .map_err(internal_err)?;

        Ok(Response::new(InjectTerminalSnapshotResponse {
            screen_data,
            scrollback_data,
            cursor_row: snapshot.cursor_row as i32,
            cursor_col: snapshot.cursor_col as i32,
            cursor_visible: snapshot.cursor_visible,
            cols: snapshot.cols as i32,
            rows: snapshot.rows as i32,
        }))
    }

    async fn delete_terminal_snapshot(
        &self,
        request: Request<DeleteTerminalSnapshotRequest>,
    ) -> Result<Response<DeleteTerminalSnapshotResponse>, Status> {
        let req = request.into_inner();
        let db_lock = self.db.lock().await;
        db_lock
            .delete_terminal_snapshot(&req.snapshot_uuid)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(DeleteTerminalSnapshotResponse {}))
    }

    async fn auto_save_terminal_snapshot(
        &self,
        request: Request<AutoSaveTerminalSnapshotRequest>,
    ) -> Result<Response<AutoSaveTerminalSnapshotResponse>, Status> {
        let req = request.into_inner();
        let db_lock = self.db.lock().await;

        let snapshot_data = {
            let mgr = self.snapshot_manager.lock().await;
            mgr.get_snapshot(&req.pane_uuid)
                .ok_or_else(|| Status::internal("no snapshot data for pane"))?
        };

        let now = chrono::Utc::now();
        let name = format!("snapshot-{}", now.format("%Y%m%d-%H%M%S"));

        let compressed_screen = zstd::encode_all(snapshot_data.screen_content.as_bytes(), 3)
            .map_err(internal_err)?;
        let empty_scrollback: &[u8] = b"";
        let compressed_scrollback = zstd::encode_all(empty_scrollback, 3)
            .map_err(internal_err)?;

        let snapshot = db_lock
            .save_terminal_snapshot(
                &req.pane_uuid,
                &req.workspace_uuid,
                &name,
                &compressed_screen,
                &compressed_scrollback,
                snapshot_data.cursor_row,
                snapshot_data.cursor_col,
                true,
                snapshot_data.cols,
                snapshot_data.rows,
                None,
                &std::collections::HashMap::new(),
            )
            .await
            .map_err(internal_err)?;

        // Enforce limit (max 50 per pane)
        let count = db_lock.count_snapshots_for_pane(&req.pane_uuid).await.map_err(internal_err)?;
        if count > 50 {
            let to_delete = count - 50;
            db_lock.delete_oldest_snapshots(&req.pane_uuid, to_delete).await.map_err(internal_err)?;
        }

        let created_at = chrono::DateTime::parse_from_rfc3339(&snapshot.created_at)
            .map(|dt| dt.timestamp())
            .unwrap_or(0);

        Ok(Response::new(AutoSaveTerminalSnapshotResponse {
            snapshot: Some(ProtoTerminalSnapshot {
                uuid: snapshot.uuid,
                pane_uuid: snapshot.pane_uuid,
                workspace_uuid: snapshot.workspace_uuid,
                name: snapshot.name,
                created_at,
                cols: snapshot.cols as i32,
                rows: snapshot.rows as i32,
                cursor_row: snapshot.cursor_row as i32,
                cursor_col: snapshot.cursor_col as i32,
                cursor_visible: snapshot.cursor_visible,
                cwd: snapshot.cwd,
            }),
        }))
    }
}

// ── Async PTY read helper ──────────────────────────────────────────────────

async fn async_read_pty(
    pty: &Option<AsyncPty>,
    buf: &mut [u8],
) -> Option<std::io::Result<usize>> {
    match pty {
        Some(pty) => Some(pty.read(buf).await),
        None => None,
    }
}

// ── Proto conversion helpers ────────────────────────────────────────────────

fn notification_to_proto(n: crate::notification_manager::Notification) -> ProtoNotification {
    ProtoNotification {
        id: n.id,
        title: n.title,
        body: n.body,
        level: n.level,
        source: n.source,
        scope_type: n.scope_type,
        scope_uuid: n.scope_uuid,
        read: n.read,
        created_at: n.created_at,
    }
}

fn server_to_proto(s: Server) -> ProtoServer {
    ProtoServer {
        uuid: s.uuid,
        name: s.name,
        host: s.host,
        port: s.port as u32,
        is_local: s.is_local,
        status: s.status.to_string(),
        created_at: s.created_at,
        updated_at: s.updated_at,
    }
}

fn workspace_to_proto(ws: Workspace) -> ProtoWorkspace {
    ProtoWorkspace {
        uuid: ws.uuid,
        server_uuid: ws.server_uuid,
        name: ws.name,
        cwd: ws.cwd,
        icon: ws.icon,
        position: ws.position,
        created_at: ws.created_at,
        updated_at: ws.updated_at,
    }
}

fn pane_to_proto(p: Pane) -> ProtoPane {
    ProtoPane {
        uuid: p.uuid,
        workspace_uuid: p.workspace_uuid,
        kind: p.kind,
        name: p.name,
        icon: p.icon,
        description: p.description,
        cwd: p.cwd,
        status: p.status.to_string(),
        width: p.width,
        height: p.height,
        position: p.position,
        tile_index: p.tile_index,
        pane_index: p.pane_index,
        extra: serde_json::to_string(&p.extra).unwrap_or_default(),
        created_at: p.created_at,
        updated_at: p.updated_at,
    }
}

fn internal_err(e: impl std::fmt::Display) -> Status {
    Status::internal(e.to_string())
}

// ── Server startup ──────────────────────────────────────────────────────────

pub async fn serve(
    db: Arc<Mutex<Database>>,
    pty_mux: Arc<Mutex<PtyMux>>,
    addon_manager: Arc<Mutex<AddonManager>>,
    workspace_addon_manager: Arc<Mutex<WorkspaceAddonManager>>,
    notification_manager: Arc<Mutex<NotificationManager>>,
    snapshot_manager: Arc<Mutex<SnapshotManager>>,
    addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = addr.parse()?;
    let svc = MaalServiceServer::new(MaalServiceImpl::new(
        db,
        pty_mux,
        addon_manager,
        workspace_addon_manager,
        notification_manager,
        snapshot_manager,
    ));

    tracing::info!("gRPC server listening on {}", addr);

    transport::Server::builder()
        .add_service(svc)
        .serve(addr)
        .await?;

    Ok(())
}
