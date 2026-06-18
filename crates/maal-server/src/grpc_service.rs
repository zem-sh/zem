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
    Pane as ProtoPane,
    PaneInput, PaneOutput,
    SaveSessionRequest, SaveSessionResponse,
    UpdatePaneRequest, UpdatePaneResponse,
    UpdateWorkspaceRequest, UpdateWorkspaceResponse, Workspace as ProtoWorkspace,
    ListEnvironmentsRequest, ListEnvironmentsResponse,
    CreateEnvironmentRequest, CreateEnvironmentResponse,
    DeleteEnvironmentRequest, DeleteEnvironmentResponse,
    Environment as ProtoEnvironment,
    ListEnvRequest, ListEnvResponse,
    GetEnvRequest, GetEnvResponse,
    SetEnvRequest, SetEnvResponse,
    RemoveEnvRequest, RemoveEnvResponse,
    ResolveEnvRequest, ResolveEnvResponse,
    Env as ProtoEnv,
    ListTasksRequest, ListTasksResponse,
    GetTaskRequest, GetTaskResponse,
    AddTaskRequest, AddTaskResponse,
    UpdateTaskRequest, UpdateTaskResponse,
    RemoveTaskRequest, RemoveTaskResponse,
    RunTaskRequest, RunTaskResponse,
    Task as ProtoTask,
    ListTabsRequest, ListTabsResponse,
    CreateTabRequest, CreateTabResponse,
    UpdateTabRequest, UpdateTabResponse,
    DeleteTabRequest, DeleteTabResponse,
    Tab as ProtoTab,
    PushNotificationRequest, PushNotificationResponse,
    ListNotificationsRequest, ListNotificationsResponse,
    ReadNotificationRequest, ReadNotificationResponse,
    MarkNotificationReadRequest, MarkNotificationReadResponse,
    RemoveNotificationRequest, RemoveNotificationResponse,
    Notification as ProtoNotification,
    GetUserInfoRequest, GetUserInfoResponse,
    ExecuteAddonCommandRequest, ExecuteAddonCommandResponse,
    ListAddonsRequest, ListAddonsResponse, AddonInfo,
};
use maal_common::types::{self, Pane, Workspace};
use maal_common::pane_addon::{PaneHandle, PaneOutputEvent};

use crate::db::Database;
use crate::pane_gateway::PaneGateway;

pub struct MaalServiceImpl {
    db: Arc<Mutex<Database>>,
    pane_gateway: Arc<PaneGateway>,
}

impl MaalServiceImpl {
    pub fn new(
        db: Arc<Mutex<Database>>,
        pane_gateway: Arc<PaneGateway>,
    ) -> Self {
        Self { db, pane_gateway }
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
        let workspaces = db.list_workspaces().await.map_err(internal_err)?;
        let proto_workspaces = workspaces.into_iter().map(workspace_to_proto).collect();
        Ok(Response::new(ListWorkspacesResponse { workspaces: proto_workspaces }))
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
        Ok(Response::new(CreateWorkspaceResponse { workspace: Some(workspace_to_proto(ws)) }))
    }

    async fn get_workspace(
        &self,
        request: Request<GetWorkspaceRequest>,
    ) -> Result<Response<GetWorkspaceResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let ws = db.get_workspace(req.id).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;
        Ok(Response::new(GetWorkspaceResponse { workspace: Some(workspace_to_proto(ws)) }))
    }

    async fn update_workspace(
        &self,
        request: Request<UpdateWorkspaceRequest>,
    ) -> Result<Response<UpdateWorkspaceResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let mut ws = db.get_workspace(req.id).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("workspace not found"))?;

        if let Some(name) = req.name { ws.name = name; }
        if req.cwd.is_some() { ws.cwd = req.cwd; }
        if req.icon.is_some() { ws.icon = req.icon; }
        ws.updated_at = chrono::Utc::now().to_rfc3339();

        let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;
        Ok(Response::new(UpdateWorkspaceResponse { workspace: Some(workspace_to_proto(ws)) }))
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

    // ── Environments ─────────────────────────────────────────────────────

    async fn list_environments(
        &self,
        request: Request<ListEnvironmentsRequest>,
    ) -> Result<Response<ListEnvironmentsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let envs = db.list_environments(req.workspace_id).await.map_err(internal_err)?;
        let proto_envs = envs.into_iter().map(environment_to_proto).collect();
        Ok(Response::new(ListEnvironmentsResponse { environments: proto_envs }))
    }

    async fn create_environment(
        &self,
        request: Request<CreateEnvironmentRequest>,
    ) -> Result<Response<CreateEnvironmentResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let env = db.create_environment(req.workspace_id, &req.name).await.map_err(internal_err)?;
        Ok(Response::new(CreateEnvironmentResponse { environment: Some(environment_to_proto(env)) }))
    }

    async fn delete_environment(
        &self,
        request: Request<DeleteEnvironmentRequest>,
    ) -> Result<Response<DeleteEnvironmentResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.delete_environment(req.id).await.map_err(internal_err)?;
        Ok(Response::new(DeleteEnvironmentResponse {}))
    }

    // ── Env ──────────────────────────────────────────────────────────────

    async fn list_env(
        &self,
        request: Request<ListEnvRequest>,
    ) -> Result<Response<ListEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let vars = db.list_env(req.workspace_id, &req.environment).await.map_err(internal_err)?;
        let proto_vars: Vec<ProtoEnv> = vars.into_iter().map(env_to_proto).collect();
        Ok(Response::new(ListEnvResponse { vars: proto_vars }))
    }

    async fn get_env(
        &self,
        request: Request<GetEnvRequest>,
    ) -> Result<Response<GetEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        match db.get_env(req.workspace_id, &req.environment, &req.key).await.map_err(internal_err)? {
            Some(v) => Ok(Response::new(GetEnvResponse { var: Some(env_to_proto(v)) })),
            None => Err(Status::not_found("env var not found")),
        }
    }

    async fn set_env(
        &self,
        request: Request<SetEnvRequest>,
    ) -> Result<Response<SetEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let var = db.set_env(req.workspace_id, &req.environment, &req.key, &req.value).await.map_err(internal_err)?;
        Ok(Response::new(SetEnvResponse { var: Some(env_to_proto(var)) }))
    }

    async fn remove_env(
        &self,
        request: Request<RemoveEnvRequest>,
    ) -> Result<Response<RemoveEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_env(req.workspace_id, &req.environment, &req.key).await.map_err(internal_err)?;
        Ok(Response::new(RemoveEnvResponse {}))
    }

    async fn resolve_env(
        &self,
        request: Request<ResolveEnvRequest>,
    ) -> Result<Response<ResolveEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let env_map = db.resolve_env(req.workspace_id, &req.environment).await.map_err(internal_err)?;
        Ok(Response::new(ResolveEnvResponse { vars: env_map }))
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    async fn list_tasks(
        &self,
        request: Request<ListTasksRequest>,
    ) -> Result<Response<ListTasksResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tasks = db.list_tasks(req.workspace_id).await.map_err(internal_err)?;
        let proto_tasks: Vec<ProtoTask> = tasks.into_iter().map(task_to_proto).collect();
        Ok(Response::new(ListTasksResponse { tasks: proto_tasks }))
    }

    async fn get_task(
        &self,
        request: Request<GetTaskRequest>,
    ) -> Result<Response<GetTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        match db.get_task(req.workspace_id, &req.name).await.map_err(internal_err)? {
            Some(t) => Ok(Response::new(GetTaskResponse { task: Some(task_to_proto(t)) })),
            None => Err(Status::not_found("task not found")),
        }
    }

    async fn add_task(
        &self,
        request: Request<AddTaskRequest>,
    ) -> Result<Response<AddTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let task = db.upsert_task(
            req.workspace_id,
            &req.name,
            &req.command,
            req.description.as_deref().unwrap_or(""),
            &req.depends,
        ).await.map_err(internal_err)?;
        Ok(Response::new(AddTaskResponse { task: Some(task_to_proto(task)) }))
    }

    async fn update_task(
        &self,
        request: Request<UpdateTaskRequest>,
    ) -> Result<Response<UpdateTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        // For update, we need to merge with existing task data
        let existing = db.get_task(req.workspace_id, &req.name).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("task not found"))?;
        let command = req.command.as_deref().unwrap_or(&existing.command);
        let description = req.description.as_deref().unwrap_or(&existing.description);
        let depends = if req.depends.is_empty() { &existing.depends } else { &req.depends };
        let task = db.upsert_task(
            req.workspace_id,
            &req.name,
            command,
            description,
            depends,
        ).await.map_err(internal_err)?;
        Ok(Response::new(UpdateTaskResponse { task: Some(task_to_proto(task)) }))
    }

    async fn remove_task(
        &self,
        request: Request<RemoveTaskRequest>,
    ) -> Result<Response<RemoveTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_task(req.workspace_id, &req.name).await.map_err(internal_err)?;
        Ok(Response::new(RemoveTaskResponse {}))
    }

    async fn run_task(
        &self,
        request: Request<RunTaskRequest>,
    ) -> Result<Response<RunTaskResponse>, Status> {
        let req = request.into_inner();
        let task_cwd = {
            let db = self.db.lock().await;
            db.get_task_cwd(req.workspace_id).await.map_err(internal_err)?
                .ok_or_else(|| Status::invalid_argument("workspace has no cwd set"))?
        };
        let task = {
            let db = self.db.lock().await;
            db.get_task(req.workspace_id, &req.name).await.map_err(internal_err)?
                .ok_or_else(|| Status::not_found("task not found"))?
        };
        let (exit_code, output) = run_command(&task_cwd, &task.command).await;
        Ok(Response::new(RunTaskResponse { exit_code, output }))
    }

    // ── Panes ────────────────────────────────────────────────────────────

    async fn list_panes(
        &self,
        request: Request<ListPanesRequest>,
    ) -> Result<Response<ListPanesResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let panes = if let Some(tab_id) = req.tab_id {
            db.list_panes_by_tab(tab_id).await.map_err(internal_err)?
        } else {
            db.list_panes(req.workspace_id).await.map_err(internal_err)?
        };
        let proto_panes = panes.into_iter().map(pane_to_proto).collect();
        Ok(Response::new(ListPanesResponse { panes: proto_panes }))
    }

    async fn create_pane(
        &self,
        request: Request<CreatePaneRequest>,
    ) -> Result<Response<CreatePaneResponse>, Status> {
        let req = request.into_inner();
        let mut pane = Pane::new(req.tab_id, req.kind, req.name);
        pane.icon = req.icon;
        pane.description = req.description;
        pane.cwd = req.cwd;
        pane.width = req.width;
        pane.height = req.height;
        pane.column_idx = req.column_idx.unwrap_or(0);
        pane.row_idx = req.row_idx.unwrap_or(0);
        pane.position = req.position.unwrap_or(0);
        if let Some(extra_str) = req.extra {
            if let Ok(extra_val) = serde_json::from_str(&extra_str) { pane.extra = extra_val; }
        }

        let db = self.db.lock().await;
        let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;
        Ok(Response::new(CreatePaneResponse { pane: Some(pane_to_proto(pane)) }))
    }

    async fn get_pane(
        &self,
        request: Request<GetPaneRequest>,
    ) -> Result<Response<GetPaneResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let pane = db.get_pane(req.id).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;
        Ok(Response::new(GetPaneResponse { pane: Some(pane_to_proto(pane)) }))
    }

    async fn update_pane(
        &self,
        request: Request<UpdatePaneRequest>,
    ) -> Result<Response<UpdatePaneResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let mut pane = db.get_pane(req.id).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        if let Some(name) = req.name { pane.name = name; }
        if req.icon.is_some() { pane.icon = req.icon; }
        if req.description.is_some() { pane.description = req.description; }
        if req.cwd.is_some() { pane.cwd = req.cwd; }
        if let Some(status) = req.status {
            pane.status = match status.as_str() {
                "running" => types::PaneStatus::Running,
                "error" => types::PaneStatus::Error,
                "exited" => types::PaneStatus::Exited,
                _ => types::PaneStatus::Idle,
            };
        }
        if let Some(w) = req.width { pane.width = Some(w); }
        if let Some(h) = req.height { pane.height = Some(h); }
        if let Some(p) = req.position { pane.position = p; }
        if let Some(t) = req.column_idx { pane.column_idx = t; }
        if let Some(p) = req.row_idx { pane.row_idx = p; }
        if let Some(extra_str) = req.extra {
            if let Ok(extra) = serde_json::from_str(&extra_str) { pane.extra = extra; }
        }
        pane.updated_at = chrono::Utc::now().to_rfc3339();

        let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;
        Ok(Response::new(UpdatePaneResponse { pane: Some(pane_to_proto(pane)) }))
    }

    async fn delete_pane(
        &self,
        request: Request<DeletePaneRequest>,
    ) -> Result<Response<DeletePaneResponse>, Status> {
        let req = request.into_inner();
        let pane_id = req.id;

        {
            let db_lock = self.db.lock().await;
            self.pane_gateway.delete_pane(pane_id, &*db_lock).await;
            db_lock.delete_pane(pane_id).await.map_err(internal_err)?;
        }

        Ok(Response::new(DeletePaneResponse {}))
    }

    // ── Tabs ────────────────────────────────────────────────────────────

    async fn list_tabs(
        &self,
        request: Request<ListTabsRequest>,
    ) -> Result<Response<ListTabsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tabs = db.list_tabs(req.workspace_id).await.map_err(internal_err)?;
        let proto_tabs = tabs.into_iter().map(tab_to_proto).collect();
        Ok(Response::new(ListTabsResponse { tabs: proto_tabs }))
    }

    async fn create_tab(
        &self,
        request: Request<CreateTabRequest>,
    ) -> Result<Response<CreateTabResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tab = db.create_tab(req.workspace_id, &req.name, req.icon.as_deref()).await.map_err(internal_err)?;
        Ok(Response::new(CreateTabResponse { tab: Some(tab_to_proto(tab)) }))
    }

    async fn update_tab(
        &self,
        request: Request<UpdateTabRequest>,
    ) -> Result<Response<UpdateTabResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tab = db.update_tab(req.id, req.name.as_deref(), req.icon.as_deref(), req.position).await.map_err(internal_err)?;
        Ok(Response::new(UpdateTabResponse { tab: Some(tab_to_proto(tab)) }))
    }

    async fn delete_tab(
        &self,
        request: Request<DeleteTabRequest>,
    ) -> Result<Response<DeleteTabResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.delete_tab(req.id).await.map_err(internal_err)?;
        Ok(Response::new(DeleteTabResponse {}))
    }

    // ── PTY Stream (bidirectional) ───────────────────────────────────────

    type StreamPaneStream = Pin<Box<dyn Stream<Item = Result<PaneOutput, Status>> + Send>>;

    async fn stream_pane(
        &self,
        request: Request<Streaming<PaneInput>>,
    ) -> Result<Response<Self::StreamPaneStream>, Status> {
        let mut input_stream = request.into_inner();
        let (output_tx, output_rx) = mpsc::channel::<Result<PaneOutput, Status>>(64);

        let pane_gateway = self.pane_gateway.clone();
        let db = self.db.clone();

        tokio::spawn(async move {
            let mut handle: Option<PaneHandle> = None;
            let mut broadcast_rx: Option<tokio::sync::broadcast::Receiver<PaneOutputEvent>> = None;
            let mut pane_kind: Option<String> = None;

            loop {
                tokio::select! {
                    msg = input_stream.message() => {
                        match msg {
                            Ok(Some(input)) => {
                                let kind = input.kind.as_str();
                                let data = &input.data;

                                match kind {
                                    "init" => {
                                        let pane_id: i32 = input.pane_id;

                                        let _init: serde_json::Value = if !data.is_empty() {
                                            serde_json::from_slice(data).unwrap_or(serde_json::Value::Null)
                                        } else {
                                            serde_json::Value::Null
                                        };

                                        let pane_kind_str = {
                                            let db_lock = db.lock().await;
                                            match db_lock.get_pane(pane_id).await {
                                                Ok(Some(pane)) => pane.kind,
                                                _ => "terminal".to_string(),
                                            }
                                        };
                                        pane_kind = Some(pane_kind_str.clone());

                                        let db_lock = db.lock().await;
                                        match pane_gateway.init_pane(pane_id, &pane_kind_str, &*db_lock).await {
                                            Ok((h, scrollback)) => {
                                                if !scrollback.is_empty() {
                                                    let _ = output_tx.send(Ok(PaneOutput {
                                                        pane_id,
                                                        data: scrollback,
                                                        kind: "output".to_string(),
                                                    })).await;
                                                }

                                                let rx = h.output_tx.subscribe();
                                                broadcast_rx = Some(rx);
                                                handle = Some(h);
                                            }
                                            Err(e) => {
                                                let _ = output_tx.send(Err(Status::internal(e))).await;
                                                break;
                                            }
                                        }
                                    }
                                    "input" => {
                                        if let Some(ref h) = handle {
                                            let kind_str = pane_kind.as_deref().unwrap_or("terminal");
                                            if let Err(e) = pane_gateway.write_input(kind_str, h.pane_id, data).await {
                                                let _ = output_tx.send(Err(
                                                    Status::internal(format!("write failed: {e}"))
                                                )).await;
                                                break;
                                            }
                                        }
                                    }
                                    "resize" => {
                                        if let Some(ref h) = handle {
                                            let kind_str = pane_kind.as_deref().unwrap_or("terminal");
                                            if let Ok(resize) = serde_json::from_slice::<serde_json::Value>(data) {
                                                let cols = resize.get("cols").and_then(|v| v.as_u64()).unwrap_or(80) as u16;
                                                let rows = resize.get("rows").and_then(|v| v.as_u64()).unwrap_or(24) as u16;
                                                let width_px = resize.get("width_px").and_then(|v| v.as_u64()).unwrap_or(640) as u16;
                                                let height_px = resize.get("height_px").and_then(|v| v.as_u64()).unwrap_or(384) as u16;
                                                let _ = pane_gateway.resize_pane(
                                                    kind_str, 0, h.pane_id,
                                                    cols, rows, width_px, height_px,
                                                ).await;
                                            }
                                        }
                                    }
                                    "focus" => {}
                                    _ => {}
                                }
                            }
                            Ok(None) => break,
                            Err(e) => {
                                tracing::warn!("PTY input stream error: {e}");
                                break;
                            }
                        }
                    }

                    result = async_broadcast_read(&mut broadcast_rx) => {
                        match result {
                            Some(Ok(event)) => {
                                let pane_id = handle.as_ref().map(|h| h.pane_id).unwrap_or(0);
                                match event {
                                    PaneOutputEvent::Data(data) => {
                                        let _ = output_tx.send(Ok(PaneOutput {
                                            pane_id,
                                            data,
                                            kind: "output".to_string(),
                                        })).await;
                                    }
                                    PaneOutputEvent::Exit(data) => {
                                        let _ = output_tx.send(Ok(PaneOutput {
                                            pane_id,
                                            data,
                                            kind: "exit".to_string(),
                                        })).await;

                                        let kind_str = pane_kind.as_deref().unwrap_or("terminal");
                                        pane_gateway.kill_pane(kind_str, 0, pane_id).await;
                                        break;
                                    }
                                }
                            }
                            Some(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => {}
                            Some(Err(tokio::sync::broadcast::error::RecvError::Closed)) => break,
                            None => {
                                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                            }
                        }
                    }
                }
            }

            if let Some(h) = handle {
                let kind_str = pane_kind.as_deref().unwrap_or("terminal");
                pane_gateway.detach_pane(kind_str, 0, h.pane_id).await;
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
        let focused_tab_id = req.focused_tab_id;
        let db = self.db.lock().await;
        db.save_session(&req.data, focused_ws, focused_pane_id, focused_tab_id).await.map_err(internal_err)?;
        Ok(Response::new(SaveSessionResponse {}))
    }

    async fn load_session(
        &self,
        _request: Request<LoadSessionRequest>,
    ) -> Result<Response<LoadSessionResponse>, Status> {
        let db = self.db.lock().await;
        let result = db.load_session().await.map_err(internal_err)?;
        match result {
            Some((data, focused_ws, focused_pane_id, focused_tab_id)) => {
                Ok(Response::new(LoadSessionResponse { data, focused_ws, focused_pane_id, focused_tab_id }))
            }
            None => Ok(Response::new(LoadSessionResponse {
                data: "{}".to_string(), focused_ws: 0, focused_pane_id: None, focused_tab_id: None,
            })),
        }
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
        Ok(Response::new(PushNotificationResponse { notification: Some(notification_to_proto(notification)) }))
    }

    async fn list_notifications(
        &self,
        request: Request<ListNotificationsRequest>,
    ) -> Result<Response<ListNotificationsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let notifications = db.list_notifications(
            req.scope_type.as_deref(), req.scope_id, req.unread_only,
        ).await.map_err(internal_err)?;
        let items = notifications.into_iter().map(notification_to_proto).collect();
        Ok(Response::new(ListNotificationsResponse { notifications: items }))
    }

    async fn read_notification(
        &self,
        request: Request<ReadNotificationRequest>,
    ) -> Result<Response<ReadNotificationResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let notification = db.get_notification(req.id).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("notification not found"))?;
        Ok(Response::new(ReadNotificationResponse { notification: Some(notification_to_proto(notification)) }))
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

    // ── User Info ─────────────────────────────────────────────────────────

    async fn get_user_info(
        &self,
        request: Request<GetUserInfoRequest>,
    ) -> Result<Response<GetUserInfoResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let user = db.get_user(&req.uuid).await.map_err(internal_err)?
            .ok_or_else(|| Status::not_found("user not found"))?;
        Ok(Response::new(GetUserInfoResponse { uuid: user.uuid, username: user.username }))
    }

    // ── Command Addon ─────────────────────────────────────────────────────

    async fn execute_addon_command(
        &self,
        request: Request<ExecuteAddonCommandRequest>,
    ) -> Result<Response<ExecuteAddonCommandResponse>, Status> {
        let req = request.into_inner();
        let params: serde_json::Value = if req.params.is_empty() {
            serde_json::Value::Null
        } else {
            serde_json::from_str(&req.params).map_err(|e| Status::invalid_argument(e.to_string()))?
        };

        let result = self.pane_gateway.execute_command(
            &req.pane_kind, &req.command, params, req.pane_id,
        ).await.map_err(internal_err)?;

        Ok(Response::new(ExecuteAddonCommandResponse { result: result.to_string() }))
    }

    async fn list_addons(
        &self,
        _request: Request<ListAddonsRequest>,
    ) -> Result<Response<ListAddonsResponse>, Status> {
        let mut addons = Vec::new();

        for name in self.pane_gateway.list_addon_names() {
            addons.push(AddonInfo { name: name.to_string(), kind: "pane".to_string(), commands: vec![] });
        }

        for (name, commands) in self.pane_gateway.get_command_addon_info() {
            addons.push(AddonInfo { name: name.to_string(), kind: "command".to_string(), commands });
        }

        Ok(Response::new(ListAddonsResponse { addons }))
    }
}

// ── Async broadcast read helper ────────────────────────────────────────────

async fn async_broadcast_read(
    rx: &mut Option<tokio::sync::broadcast::Receiver<PaneOutputEvent>>,
) -> Option<Result<PaneOutputEvent, tokio::sync::broadcast::error::RecvError>> {
    match rx {
        Some(rx) => Some(rx.recv().await),
        None => None,
    }
}

// ── Run a shell command ────────────────────────────────────────────────────

async fn run_command(cwd: &str, command: &str) -> (i32, String) {
    let output = tokio::process::Command::new("sh")
        .arg("-c")
        .arg(command)
        .current_dir(cwd)
        .output()
        .await;
    match output {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout).to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).to_string();
            let mut result = stdout;
            if !stderr.is_empty() {
                if !result.is_empty() {
                    result.push('\n');
                }
                result.push_str(&stderr);
            }
            (output.status.code().unwrap_or(-1), result)
        }
        Err(e) => (-1, format!("failed to run command: {e}")),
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

fn environment_to_proto(env: crate::db::Environment) -> ProtoEnvironment {
    ProtoEnvironment {
        id: env.id,
        workspace_id: env.workspace_id,
        name: env.name,
        created_at: env.created_at,
        updated_at: env.updated_at,
    }
}

fn env_to_proto(e: maal_common::Env) -> ProtoEnv {
    ProtoEnv {
        key: e.key,
        value: e.value,
        environment: e.environment,
        created_at: e.created_at,
        updated_at: e.updated_at,
    }
}

fn task_to_proto(t: maal_common::Task) -> ProtoTask {
    ProtoTask {
        name: t.name,
        command: t.command,
        description: Some(t.description),
        depends: t.depends,
    }
}

fn pane_to_proto(p: Pane) -> ProtoPane {
    ProtoPane {
        id: p.id, tab_id: p.tab_id, kind: p.kind,
        name: p.name, icon: p.icon, description: p.description,
        cwd: p.cwd, status: p.status.to_string(),
        width: p.width, height: p.height, position: p.position,
        column_idx: p.column_idx, row_idx: p.row_idx,
        extra: serde_json::to_string(&p.extra).unwrap_or_default(),
        created_at: p.created_at, updated_at: p.updated_at,
    }
}

fn tab_to_proto(t: maal_common::types::Tab) -> ProtoTab {
    ProtoTab {
        id: t.id,
        workspace_id: t.workspace_id,
        name: t.name,
        icon: t.icon,
        position: t.position,
        created_at: t.created_at,
        updated_at: t.updated_at,
    }
}

fn internal_err(e: impl std::fmt::Display) -> Status {
    Status::internal(e.to_string())
}

// ── Server startup ──────────────────────────────────────────────────────────

pub async fn serve(
    db: Arc<Mutex<Database>>,
    pane_gateway: Arc<PaneGateway>,
    addr: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = addr.parse()?;
    let svc = MaalServiceServer::new(MaalServiceImpl::new(db.clone(), pane_gateway.clone()));
    tracing::info!("gRPC server listening on {}", addr);

    let server = transport::Server::builder().add_service(svc).serve(addr);
    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    tokio::select! {
        result = server => { result?; }
        _ = tokio::signal::ctrl_c() => {
            tracing::info!("Shutting down (SIGINT)...");
            pane_gateway.on_shutdown().await;
        }
        _ = sigterm.recv() => {
            tracing::info!("Shutting down (SIGTERM)...");
            pane_gateway.on_shutdown().await;
        }
    }
    Ok(())
}
