use std::pin::Pin;
use std::sync::Arc;

use futures_util::Stream;
use tokio::sync::{mpsc, Mutex};
use tonic::{transport, Request, Response, Status, Streaming};

use maal_common::proto::maal_service_server::{MaalService, MaalServiceServer};
use maal_common::proto::{
    CreatePaneRequest, CreatePaneResponse, CreateWorkspaceRequest, CreateWorkspaceResponse,
    DeletePaneRequest, DeletePaneResponse, DeleteWorkspaceRequest, DeleteWorkspaceResponse,
    GetPaneRequest, GetPaneResponse,
    GetWorkspaceRequest, GetWorkspaceResponse,
    ListPanesRequest, ListPanesResponse,
    ListWorkspacesRequest, ListWorkspacesResponse,
    LoadSessionRequest, LoadSessionResponse,
    Pane as ProtoPane, PaneExit,
    PaneInput, PaneOutput, PaneStatus as ProtoPaneStatus,
    SaveSessionRequest, SaveSessionResponse,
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
    SavePaneScrollbackRequest, SavePaneScrollbackResponse,
    LoadPaneScrollbackRequest, LoadPaneScrollbackResponse,
};
use maal_common::types::{self, Pane, Workspace};

use crate::addon_manager::AddonManager;
use crate::db::Database;
use crate::pty_mux::{self, PtyMux, PtyHandle};
use crate::scrollback::ScrollbackManager;
use crate::scrollback_persister;
use crate::workspace_addon_manager::WorkspaceAddonManager;

pub struct MaalServiceImpl {
    db: Arc<Mutex<Database>>,
    pty_mux: Arc<Mutex<PtyMux>>,
    addon_manager: Arc<Mutex<AddonManager>>,
    workspace_addon_manager: Arc<Mutex<WorkspaceAddonManager>>,
    scrollback_manager: Arc<Mutex<ScrollbackManager>>,
}

impl MaalServiceImpl {
    pub fn new(
        db: Arc<Mutex<Database>>,
        pty_mux: Arc<Mutex<PtyMux>>,
        addon_manager: Arc<Mutex<AddonManager>>,
        workspace_addon_manager: Arc<Mutex<WorkspaceAddonManager>>,
        scrollback_manager: Arc<Mutex<ScrollbackManager>>,
    ) -> Self {
        Self {
            db,
            pty_mux,
            addon_manager,
            workspace_addon_manager,
            scrollback_manager,
        }
    }
}

#[tonic::async_trait]
impl MaalService for MaalServiceImpl {
    // ── Workspaces ───────────────────────────────────────────────────────

    async fn list_workspaces(
        &self,
        _request: Request<ListWorkspacesRequest>,
    ) -> Result<Response<ListWorkspacesResponse>, Status> {
        let db = self.db.lock().await;
        let workspaces = db
            .list_workspaces()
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
        let mut ws = Workspace::new(req.name);
        ws.cwd = req.cwd;
        ws.icon = req.icon;

        let db = self.db.lock().await;
        let existing = db.list_workspaces().await.map_err(internal_err)?;
        ws.position = existing.len() as u32;

        let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;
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
            .get_workspace(req.id)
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
            .get_workspace(req.id)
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

        let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;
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
        db.delete_workspace(req.id).await.map_err(internal_err)?;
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
            .list_panes(req.workspace_id)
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
        let mut pane = Pane::new(req.workspace_id, req.kind, req.name);
        pane.icon = req.icon;
        pane.description = req.description;
        pane.cwd = req.cwd;
        pane.width = req.width;
        pane.height = req.height;
        pane.column_idx = req.column_idx.unwrap_or(0);
        pane.row_idx = req.row_idx.unwrap_or(0);
        pane.position = req.position.unwrap_or(0);
        if let Some(extra_str) = req.extra {
            if let Ok(extra_val) = serde_json::from_str(&extra_str) {
                pane.extra = extra_val;
            }
        }

        let db = self.db.lock().await;
        let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;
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
            .get_pane(req.id)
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
            .get_pane(req.id)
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
        if let Some(t) = req.column_idx {
            pane.column_idx = t;
        }
        if let Some(p) = req.row_idx {
            pane.row_idx = p;
        }
        if let Some(extra_str) = req.extra {
            if let Ok(extra) = serde_json::from_str(&extra_str) {
                pane.extra = extra;
            }
        }
        pane.updated_at = chrono::Utc::now().to_rfc3339();

        let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;
        Ok(Response::new(UpdatePaneResponse {
            pane: Some(pane_to_proto(pane)),
        }))
    }

    async fn delete_pane(
        &self,
        request: Request<DeletePaneRequest>,
    ) -> Result<Response<DeletePaneResponse>, Status> {
        let req = request.into_inner();
        let pane_id = req.id;

        {
            let mut mgr = self.scrollback_manager.lock().await;
            mgr.remove_buffer(pane_id);
        }
        {
            let db_lock = self.db.lock().await;
            if let Err(e) = db_lock.clear_pane_data(pane_id, "scrollback").await {
                tracing::warn!("Failed to clear scrollback for {}: {}", pane_id, e);
            }
            db_lock.delete_pane(pane_id).await.map_err(internal_err)?;
        }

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
        let scrollback_manager = self.scrollback_manager.clone();
        let db = self.db.clone();

        tokio::spawn(async move {
            let mut handle: Option<PtyHandle> = None;
            let mut broadcast_rx: Option<tokio::sync::broadcast::Receiver<Vec<u8>>> = None;

            loop {
                tokio::select! {
                    msg = input_stream.message() => {
                        match msg {
                            Ok(Some(input)) => {
                                if let Some(pane_init) = input.data {
                                    match pane_init {
                                        maal_common::proto::pane_input::Data::Init(_init) => {
                                            let pane_id: i32 = input.pane_id;
                                            let cols = 80u16;
                                            let rows = 24u16;

                                            let existing_pty = {
                                                let mux = pty_mux.lock().await;
                                                mux.has_pane(0, pane_id)
                                            };

                                            if existing_pty {
                                                tracing::info!("Reattaching to existing PTY for pane {}", pane_id);

                                                let attach_result = {
                                                    let mut mux = pty_mux.lock().await;
                                                    mux.attach_pane(0, pane_id)
                                                };

                                                match attach_result {
                                                    Ok(h) => {
                                                        let shell = std::env::var("SHELL")
                                                            .unwrap_or_else(|_| "/bin/zsh".to_string());
                                                        let shell_name = std::path::Path::new(&shell)
                                                            .file_name()
                                                            .and_then(|n| n.to_str())
                                                            .unwrap_or("sh")
                                                            .to_string();

                                                        let _ = output_tx.send(Ok(PaneOutput {
                                                            pane_id,
                                                            data: Some(pane_output::Data::Status(
                                                                ProtoPaneStatus {
                                                                    shell: shell_name,
                                                                },
                                                            )),
                                                        })).await;

                                                        {
                                                            let mgr = scrollback_manager.lock().await;
                                                            let scrollback = mgr.get_history(pane_id);
                                                            drop(mgr);
                                                            if !scrollback.is_empty() {
                                                                let _ = output_tx.send(Ok(PaneOutput {
                                                                    pane_id,
                                                                    data: Some(pane_output::Data::Output(scrollback)),
                                                                })).await;
                                                            }
                                                        }

                                                        let rx = h.output_tx.subscribe();
                                                        broadcast_rx = Some(rx);
                                                        handle = Some(h);
                                                    }
                                                    Err(e) => {
                                                        let _ = output_tx.send(Err(
                                                            Status::internal(e)
                                                        )).await;
                                                        break;
                                                    }
                                                }
                                            } else {
                                                tracing::info!("Spawning new PTY for pane {}", pane_id);

                                                let env_vars = std::collections::HashMap::new();

                                                {
                                                    let mut mgr = scrollback_manager.lock().await;
                                                    mgr.create_buffer(pane_id);
                                                }

                                                {
                                                    let db_lock = db.lock().await;
                                                    if let Ok(Some(saved)) = db_lock.load_pane_data(pane_id, "scrollback").await {
                                                        tracing::info!(
                                                            "Reattach: loaded {} bytes of scrollback for pane {}",
                                                            saved.len(),
                                                            pane_id
                                                        );
                                                        if !saved.is_empty() {
                                                            let _ = output_tx.send(Ok(PaneOutput {
                                                                pane_id,
                                                                data: Some(pane_output::Data::Output(saved)),
                                                            })).await;
                                                        }
                                                    }
                                                }

                                                let effective_cwd = {
                                                    let db_lock = db.lock().await;
                                                    db_lock.get_pane_cwd(pane_id).await.unwrap_or(None)
                                                }.or_else(|| dirs::home_dir().map(|p| p.to_string_lossy().into_owned()));

                                                if let Some(ref c) = effective_cwd {
                                                    let mut mgr = scrollback_manager.lock().await;
                                                    mgr.set_cwd(pane_id, c);
                                                }
                                                let effective_cwd_ref = effective_cwd.as_deref();

                                                let spawn_result = {
                                                    let mut mux = pty_mux.lock().await;
                                                    mux.spawn_pane(
                                                        0,
                                                        pane_id,
                                                        effective_cwd_ref,
                                                        cols,
                                                        rows,
                                                        &env_vars,
                                                        scrollback_manager.clone(),
                                                        db.clone(),
                                                    )
                                                };

                                                match spawn_result {
                                                    Ok(h) => {
                                                        let shell = std::env::var("SHELL")
                                                            .unwrap_or_else(|_| "/bin/zsh".to_string());
                                                        let shell_name = std::path::Path::new(&shell)
                                                            .file_name()
                                                            .and_then(|n| n.to_str())
                                                            .unwrap_or("sh")
                                                            .to_string();

                                                        let _ = output_tx.send(Ok(PaneOutput {
                                                            pane_id,
                                                            data: Some(pane_output::Data::Status(
                                                                ProtoPaneStatus {
                                                                    shell: shell_name,
                                                                },
                                                            )),
                                                        })).await;

                                                        let rx = h.output_tx.subscribe();
                                                        broadcast_rx = Some(rx);
                                                        handle = Some(h);
                                                    }
                                                    Err(e) => {
                                                        let _ = output_tx.send(Err(
                                                            Status::internal(e)
                                                        )).await;
                                                        break;
                                                    }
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
                                                    h.session_id,
                                                    h.pane_id,
                                                    resize.cols as u16,
                                                    resize.rows as u16,
                                                    resize.width_px as u16,
                                                    resize.height_px as u16,
                                                );
                                            }
                                        }
                                        maal_common::proto::pane_input::Data::Focus(_) => {}
                                    }
                                }
                            }
                            Ok(None) => {
                                break;
                            }
                            Err(e) => {
                                tracing::warn!("PTY input stream error: {e}");
                                break;
                            }
                        }
                    }

                    result = async_broadcast_read(&mut broadcast_rx) => {
                        match result {
                            Some(Ok(data)) => {
                                if data.is_empty() {
                                    if let Some(ref h) = handle {
                                        let exit_code = pty_mux::reap_child_nonblocking(h.child_pid)
                                            .unwrap_or(0);

                                        tracing::info!("Pane {} exited (code={}), cleaning up", h.pane_id, exit_code);

                                        {
                                            let mut mgr = scrollback_manager.lock().await;
                                            mgr.remove_buffer(h.pane_id);

                                            let db_lock = db.lock().await;
                                            if let Err(e) = db_lock.clear_pane_data(h.pane_id, "scrollback").await {
                                                tracing::warn!("Failed to clear scrollback for {}: {}", h.pane_id, e);
                                            } else {
                                                tracing::info!("Cleared scrollback chunks for pane {}", h.pane_id);
                                            }
                                        }

                                        let _ = output_tx.send(Ok(PaneOutput {
                                            pane_id: h.pane_id,
                                            data: Some(pane_output::Data::Exit(PaneExit {
                                                code: exit_code,
                                            })),
                                        })).await;
                                        let mut mux = pty_mux.lock().await;
                                        mux.kill_pane(h.session_id, h.pane_id);
                                    }
                                    break;
                                }

                                let _ = output_tx.send(Ok(PaneOutput {
                                    pane_id: handle.as_ref().map(|h| h.pane_id()).unwrap_or(0),
                                    data: Some(pane_output::Data::Output(data)),
                                })).await;
                            }
                            Some(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => {}
                            Some(Err(tokio::sync::broadcast::error::RecvError::Closed)) => {
                                break;
                            }
                            None => {
                                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                            }
                        }
                    }
                }
            }

            if let Some(h) = handle {
                let mut mux = pty_mux.lock().await;
                mux.detach_pane(h.session_id, h.pane_id);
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
        let focused_ws = req.focused_ws.unwrap_or(0);
        let focused_pane_id = req.focused_pane_id;
        let db = self.db.lock().await;
        db.save_session(&req.data, focused_ws, focused_pane_id)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(SaveSessionResponse {}))
    }

    async fn load_session(
        &self,
        _request: Request<LoadSessionRequest>,
    ) -> Result<Response<LoadSessionResponse>, Status> {
        let db = self.db.lock().await;
        let result = db
            .load_session()
            .await
            .map_err(internal_err)?;
        match result {
            Some((data, focused_ws, focused_pane_id)) => {
                Ok(Response::new(LoadSessionResponse { data, focused_ws, focused_pane_id }))
            }
            None => Ok(Response::new(LoadSessionResponse {
                data: "{}".to_string(),
                focused_ws: 0,
                focused_pane_id: None,
            })),
        }
    }

    // ── Addons ────────────────────────────────────────────────────────────

    async fn pane_addon_commands(
        &self,
        request: Request<PaneAddonCommandsRequest>,
    ) -> Result<Response<PaneAddonCommandsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let pane = db
            .get_pane(req.pane_id)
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
            .get_pane(req.pane_id)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        let workspace = db
            .get_workspace(pane.workspace_id)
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
        _request: Request<WorkspaceAddonCommandsRequest>,
    ) -> Result<Response<WorkspaceAddonCommandsResponse>, Status> {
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
            .get_workspace(req.workspace_id)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;

        let panes = db
            .list_panes(req.workspace_id)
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
        let db = self.db.lock().await;
        let notification = db.push_notification(
            &req.title, &req.body, &req.level, &req.source,
            &req.scope_type, req.scope_id,
        ).await.map_err(internal_err)?;
        Ok(Response::new(PushNotificationResponse {
            notification: Some(notification_to_proto(notification)),
        }))
    }

    async fn list_notifications(
        &self,
        request: Request<ListNotificationsRequest>,
    ) -> Result<Response<ListNotificationsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let notifications = db.list_notifications(
            req.scope_type.as_deref(),
            req.scope_id,
            req.unread_only,
        ).await.map_err(internal_err)?;
        let items = notifications.into_iter().map(|n| notification_to_proto(n)).collect();
        Ok(Response::new(ListNotificationsResponse { notifications: items }))
    }

    async fn read_notification(
        &self,
        request: Request<ReadNotificationRequest>,
    ) -> Result<Response<ReadNotificationResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let notification = db.get_notification(req.id)
            .await.map_err(internal_err)?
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
        let db = self.db.lock().await;
        db.mark_notification_read(req.id).await.map_err(internal_err)?;
        Ok(Response::new(MarkNotificationReadResponse {}))
    }

    async fn remove_notification(
        &self,
        request: Request<RemoveNotificationRequest>,
    ) -> Result<Response<RemoveNotificationResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_notification(req.id).await.map_err(internal_err)?;
        Ok(Response::new(RemoveNotificationResponse {}))
    }

    // ── Dev Tools ────────────────────────────────────────────────────────

    async fn list_dev_tools(
        &self,
        request: Request<ListDevToolsRequest>,
    ) -> Result<Response<ListDevToolsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tools = db.list_dev_tools(req.workspace_id)
            .await.map_err(|e| Status::internal(e.to_string()))?;

        let proto_tools: Vec<ProtoDevTool> = tools
            .into_iter()
            .map(|t| ProtoDevTool {
                name: t.name, version: t.version,
                installed: t.installed, latest: None, source: t.source,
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
            req.workspace_id, &req.name,
            req.version.as_deref().unwrap_or("latest"),
            false, "mise",
        ).await.map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(AddDevToolResponse {
            tool: Some(ProtoDevTool {
                name: tool.name, version: tool.version,
                installed: tool.installed, latest: None, source: tool.source,
            }),
        }))
    }

    async fn remove_dev_tool(
        &self,
        request: Request<RemoveDevToolRequest>,
    ) -> Result<Response<RemoveDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_dev_tool(req.workspace_id, &req.name)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveDevToolResponse {}))
    }

    async fn install_dev_tool(
        &self,
        request: Request<InstallDevToolRequest>,
    ) -> Result<Response<InstallDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.update_dev_tool(req.workspace_id, &req.name, None, Some(true))
            .await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(InstallDevToolResponse {}))
    }

    async fn uninstall_dev_tool(
        &self,
        request: Request<UninstallDevToolRequest>,
    ) -> Result<Response<UninstallDevToolResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.update_dev_tool(req.workspace_id, &req.name, None, Some(false))
            .await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(UninstallDevToolResponse {}))
    }

    async fn list_dev_tool_versions(
        &self,
        _request: Request<ListDevToolVersionsRequest>,
    ) -> Result<Response<ListDevToolVersionsResponse>, Status> {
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
        let vars = db.list_env_vars(req.workspace_id)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        let proto_vars: Vec<ProtoEnvVar> = vars
            .into_iter().map(|v| ProtoEnvVar { key: v.key, value: v.value }).collect();
        Ok(Response::new(ListEnvVarsResponse { vars: proto_vars }))
    }

    async fn get_env_var(
        &self,
        request: Request<GetEnvVarRequest>,
    ) -> Result<Response<GetEnvVarResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let var = db.get_env_var(req.workspace_id, &req.key)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        match var {
            Some(v) => Ok(Response::new(GetEnvVarResponse {
                var: Some(ProtoEnvVar { key: v.key, value: v.value }),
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
        let var = db.set_env_var(req.workspace_id, &req.key, &req.value)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(SetEnvVarResponse {
            var: Some(ProtoEnvVar { key: var.key, value: var.value }),
        }))
    }

    async fn remove_env_var(
        &self,
        request: Request<RemoveEnvVarRequest>,
    ) -> Result<Response<RemoveEnvVarResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_env_var(req.workspace_id, &req.key)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveEnvVarResponse {}))
    }

    async fn resolve_env(
        &self,
        request: Request<ResolveEnvRequest>,
    ) -> Result<Response<ResolveEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let vars = db.list_env_vars(req.workspace_id)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        let env_map: std::collections::HashMap<String, String> = vars
            .into_iter().map(|v| (v.key, v.value)).collect();
        Ok(Response::new(ResolveEnvResponse { vars: env_map }))
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    async fn list_tasks(
        &self,
        request: Request<ListTasksRequest>,
    ) -> Result<Response<ListTasksResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tasks = db.list_tasks(req.workspace_id)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        let proto_tasks: Vec<ProtoTask> = tasks
            .into_iter().map(|t| ProtoTask {
                name: t.name, command: t.command,
                description: Some(t.description), depends: t.depends, cwd: t.cwd,
            }).collect();
        Ok(Response::new(ListTasksResponse { tasks: proto_tasks }))
    }

    async fn get_task(
        &self,
        request: Request<GetTaskRequest>,
    ) -> Result<Response<GetTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let task = db.get_task(req.workspace_id, &req.name)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        match task {
            Some(t) => Ok(Response::new(GetTaskResponse {
                task: Some(ProtoTask {
                    name: t.name, command: t.command,
                    description: Some(t.description), depends: t.depends, cwd: t.cwd,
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
            req.workspace_id, &req.name, &req.command,
            req.description.as_deref().unwrap_or(""),
            &req.depends, req.cwd.as_deref(),
        ).await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(AddTaskResponse {
            task: Some(ProtoTask {
                name: task.name, command: task.command,
                description: Some(task.description), depends: task.depends, cwd: task.cwd,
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
            req.workspace_id, &req.name,
            req.command.as_deref(), req.description.as_deref(),
            depends, req.cwd.as_deref(),
        ).await.map_err(|e| Status::internal(e.to_string()))?;

        let task = db.get_task(req.workspace_id, &req.name)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        match task {
            Some(t) => Ok(Response::new(UpdateTaskResponse {
                task: Some(ProtoTask {
                    name: t.name, command: t.command,
                    description: Some(t.description), depends: t.depends, cwd: t.cwd,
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
        db.remove_task(req.workspace_id, &req.name)
            .await.map_err(|e| Status::internal(e.to_string()))?;
        Ok(Response::new(RemoveTaskResponse {}))
    }

    async fn run_task(
        &self,
        request: Request<RunTaskRequest>,
    ) -> Result<Response<RunTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let task = db.get_task(req.workspace_id, &req.name)
            .await.map_err(|e| Status::internal(e.to_string()))?;

        match task {
            Some(t) => {
                drop(db);
                let cwd = req.cwd.or(t.cwd)
                    .unwrap_or_else(|| std::env::current_dir().unwrap().to_string_lossy().to_string());
                let output = std::process::Command::new("sh")
                    .arg("-c").arg(&t.command).current_dir(&cwd).output()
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
        let db = self.db.lock().await;
        let user = db.get_user(&req.uuid).await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("user not found"))?;
        Ok(Response::new(GetUserInfoResponse {
            uuid: user.uuid,
            username: user.username,
        }))
    }

    // ── Scrollback ─────────────────────────────────────────────────────────

    async fn save_pane_scrollback(
        &self,
        request: Request<SavePaneScrollbackRequest>,
    ) -> Result<Response<SavePaneScrollbackResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.save_pane_data(req.pane_id, "scrollback", &req.content)
            .await.map_err(internal_err)?;
        Ok(Response::new(SavePaneScrollbackResponse {}))
    }

    async fn load_pane_scrollback(
        &self,
        request: Request<LoadPaneScrollbackRequest>,
    ) -> Result<Response<LoadPaneScrollbackResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let content = db.load_pane_data(req.pane_id, "scrollback")
            .await.map_err(internal_err)?.unwrap_or_default();
        Ok(Response::new(LoadPaneScrollbackResponse { content }))
    }
}

// ── Async broadcast read helper ────────────────────────────────────────────

async fn async_broadcast_read(
    rx: &mut Option<tokio::sync::broadcast::Receiver<Vec<u8>>>,
) -> Option<Result<Vec<u8>, tokio::sync::broadcast::error::RecvError>> {
    match rx {
        Some(rx) => Some(rx.recv().await),
        None => None,
    }
}

// ── Proto conversion helpers ────────────────────────────────────────────────

fn notification_to_proto(n: crate::db::Notification) -> ProtoNotification {
    let created_at = chrono::DateTime::parse_from_rfc3339(&n.created_at)
        .map(|dt| dt.timestamp()).unwrap_or(0);
    ProtoNotification {
        id: n.id, title: n.title, body: n.body, level: n.level,
        source: n.source, scope_type: n.scope_type, scope_id: n.scope_id,
        read: n.read, created_at,
    }
}

fn workspace_to_proto(ws: Workspace) -> ProtoWorkspace {
    ProtoWorkspace {
        id: ws.id, name: ws.name,
        cwd: ws.cwd, icon: ws.icon, position: ws.position,
        created_at: ws.created_at, updated_at: ws.updated_at,
    }
}

fn pane_to_proto(p: Pane) -> ProtoPane {
    ProtoPane {
        id: p.id, workspace_id: p.workspace_id, kind: p.kind,
        name: p.name, icon: p.icon, description: p.description,
        cwd: p.cwd, status: p.status.to_string(),
        width: p.width, height: p.height, position: p.position,
        column_idx: p.column_idx, row_idx: p.row_idx,
        extra: serde_json::to_string(&p.extra).unwrap_or_default(),
        created_at: p.created_at, updated_at: p.updated_at,
    }
}

fn internal_err(e: impl std::fmt::Display) -> Status {
    Status::internal(e.to_string())
}

async fn flush_scrollback(
    scrollback_manager: &Arc<Mutex<ScrollbackManager>>,
    db: &Arc<Mutex<Database>>,
) {
    scrollback_persister::flush_now(scrollback_manager, db).await;
}

// ── Server startup ──────────────────────────────────────────────────────────

pub async fn serve(
    db: Arc<Mutex<Database>>,
    pty_mux: Arc<Mutex<PtyMux>>,
    addon_manager: Arc<Mutex<AddonManager>>,
    workspace_addon_manager: Arc<Mutex<WorkspaceAddonManager>>,
    scrollback_manager: Arc<Mutex<ScrollbackManager>>,
    addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = addr.parse()?;
    let svc = MaalServiceServer::new(MaalServiceImpl::new(
        db.clone(), pty_mux, addon_manager,
        workspace_addon_manager, scrollback_manager.clone(),
    ));
    tracing::info!("gRPC server listening on {}", addr);

    let server = transport::Server::builder().add_service(svc).serve(addr);
    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    tokio::select! {
        result = server => { result?; }
        _ = tokio::signal::ctrl_c() => {
            tracing::info!("Shutting down (SIGINT), saving scrollback...");
            flush_scrollback(&scrollback_manager, &db).await;
        }
        _ = sigterm.recv() => {
            tracing::info!("Shutting down (SIGTERM), saving scrollback...");
            flush_scrollback(&scrollback_manager, &db).await;
        }
    }
    Ok(())
}
