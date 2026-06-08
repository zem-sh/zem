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
    GetWorkspaceRequest, GetWorkspaceResponse, InstallMiseAllRequest, InstallMiseAllResponse,
    InstallMiseToolRequest, InstallMiseToolResponse,
    ListMiseRemoteRequest, ListMiseRemoteResponse,
    ListMiseTasksRequest, ListMiseTasksResponse,
    ListMiseToolsRequest, ListMiseToolsResponse,
    ListPanesRequest, ListPanesResponse,
    ListServersRequest, ListServersResponse, ListWorkspacesRequest, ListWorkspacesResponse,
    LoadSessionRequest, LoadSessionResponse, MiseTask as ProtoMiseTask,
    MiseTaskOutput, MiseTool as ProtoMiseTool,
    Pane as ProtoPane, PaneExit, PaneError,
    PaneInput, PaneOutput, PaneStatus as ProtoPaneStatus,
    RemoveServerRequest, RemoveServerResponse,
    ResolveMiseEnvRequest, ResolveMiseEnvResponse,
    RunMiseTaskRequest,
    SaveSessionRequest, SaveSessionResponse,
    Server as ProtoServer,
    TrustMiseConfigRequest, TrustMiseConfigResponse,
    UninstallMiseToolRequest, UninstallMiseToolResponse,
    UpdatePaneRequest, UpdatePaneResponse,
    UpdateWorkspaceRequest, UpdateWorkspaceResponse, Workspace as ProtoWorkspace, pane_output,
};
use maal_common::types::{self, Pane, Server, ServerStatus, Workspace};

use crate::db::Database;
use crate::pty_mux::{self, AsyncPty, PtyMux, PtyHandle};

pub struct MaalServiceImpl {
    db: Arc<Mutex<Database>>,
    pty_mux: Arc<Mutex<PtyMux>>,
}

impl MaalServiceImpl {
    pub fn new(db: Arc<Mutex<Database>>, pty_mux: Arc<Mutex<PtyMux>>) -> Self {
        Self { db, pty_mux }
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

                                            // Resolve mise env for this cwd
                                            let env_vars = crate::mise::resolve_env(cwd)
                                                .await
                                                .map(|e| e.vars)
                                                .unwrap_or_default();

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

            // Cleanup: detach PTY
            if let Some(h) = handle {
                let mut mux = pty_mux.lock().await;
                mux.detach_pane(&h.session_id, &h.pane_id);
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(output_rx);
        Ok(Response::new(Box::pin(stream)))
    }

    // ── Mise Tools ───────────────────────────────────────────────────────

    async fn list_mise_tools(
        &self,
        request: Request<ListMiseToolsRequest>,
    ) -> Result<Response<ListMiseToolsResponse>, Status> {
        let req = request.into_inner();
        let tools = crate::mise::list_tools(req.cwd.as_deref())
            .await
            .map_err(internal_err)?;
        let proto_tools = tools
            .into_iter()
            .map(|t| ProtoMiseTool {
                name: t.name,
                version: t.version,
                installed: t.installed,
                latest: t.latest,
            })
            .collect();
        Ok(Response::new(ListMiseToolsResponse { tools: proto_tools }))
    }

    async fn list_mise_remote(
        &self,
        request: Request<ListMiseRemoteRequest>,
    ) -> Result<Response<ListMiseRemoteResponse>, Status> {
        let req = request.into_inner();
        let versions = crate::mise::list_remote_tools(req.tool_name.as_deref())
            .await
            .map_err(internal_err)?;
        Ok(Response::new(ListMiseRemoteResponse { versions }))
    }

    async fn install_mise_tool(
        &self,
        request: Request<InstallMiseToolRequest>,
    ) -> Result<Response<InstallMiseToolResponse>, Status> {
        let req = request.into_inner();
        crate::mise::install_tool(&req.name, req.version.as_deref())
            .await
            .map_err(internal_err)?;
        Ok(Response::new(InstallMiseToolResponse {}))
    }

    async fn uninstall_mise_tool(
        &self,
        request: Request<UninstallMiseToolRequest>,
    ) -> Result<Response<UninstallMiseToolResponse>, Status> {
        let req = request.into_inner();
        crate::mise::uninstall_tool(&req.name, &req.version)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(UninstallMiseToolResponse {}))
    }

    async fn list_mise_tasks(
        &self,
        request: Request<ListMiseTasksRequest>,
    ) -> Result<Response<ListMiseTasksResponse>, Status> {
        let req = request.into_inner();
        let tasks = crate::mise::list_tasks(req.cwd.as_deref())
            .await
            .map_err(internal_err)?;
        let proto_tasks = tasks
            .into_iter()
            .map(|t| ProtoMiseTask {
                name: t.name,
                description: t.description,
                sources: t.sources,
                depends: t.depends,
            })
            .collect();
        Ok(Response::new(ListMiseTasksResponse { tasks: proto_tasks }))
    }

    type RunMiseTaskStream = Pin<
        Box<dyn Stream<Item = Result<MiseTaskOutput, Status>> + Send>,
    >;

    async fn run_mise_task(
        &self,
        request: Request<RunMiseTaskRequest>,
    ) -> Result<Response<Self::RunMiseTaskStream>, Status> {
        let req = request.into_inner();
        let (tx_raw, mut rx_raw) = tokio::sync::mpsc::channel::<std::io::Result<String>>(64);
        let (tx, rx) = tokio::sync::mpsc::channel::<Result<MiseTaskOutput, Status>>(64);
        let task_name = req.task_name;
        let cwd = req.cwd;

        let tx_err = tx_raw.clone();
        tokio::spawn(async move {
            let result = crate::mise::run_task(
                &task_name,
                cwd.as_deref(),
                tx_raw,
            ).await;
            if let Err(e) = result {
                let _ = tx_err.send(Err(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    e.to_string(),
                ))).await;
            }
        });

        tokio::spawn(async move {
            while let Some(msg) = rx_raw.recv().await {
                match msg {
                    Ok(line) => {
                        let _ = tx.send(Ok(MiseTaskOutput { line })).await;
                    }
                    Err(e) => {
                        let _ = tx.send(Err(Status::internal(e.to_string()))).await;
                    }
                }
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }

    async fn resolve_mise_env(
        &self,
        request: Request<ResolveMiseEnvRequest>,
    ) -> Result<Response<ResolveMiseEnvResponse>, Status> {
        let req = request.into_inner();
        let env = crate::mise::resolve_env(req.cwd.as_deref())
            .await
            .map_err(internal_err)?;
        Ok(Response::new(ResolveMiseEnvResponse { vars: env.vars }))
    }

    async fn install_mise_all(
        &self,
        request: Request<InstallMiseAllRequest>,
    ) -> Result<Response<InstallMiseAllResponse>, Status> {
        let req = request.into_inner();
        crate::mise::install_all(req.cwd.as_deref())
            .await
            .map_err(internal_err)?;
        Ok(Response::new(InstallMiseAllResponse {}))
    }

    async fn trust_mise_config(
        &self,
        request: Request<TrustMiseConfigRequest>,
    ) -> Result<Response<TrustMiseConfigResponse>, Status> {
        let req = request.into_inner();
        crate::mise::trust_config(&req.path)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(TrustMiseConfigResponse {}))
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
    addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = addr.parse()?;
    let svc = MaalServiceServer::new(MaalServiceImpl::new(db, pty_mux));

    tracing::info!("gRPC server listening on {}", addr);

    transport::Server::builder()
        .add_service(svc)
        .serve(addr)
        .await?;

    Ok(())
}
