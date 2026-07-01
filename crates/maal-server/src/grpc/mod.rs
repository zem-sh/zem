pub(crate) mod admin;
pub(crate) mod addon_db;
mod env;
mod environment;
mod helpers;
mod notification;
mod pane;
mod tab;
mod task;
mod workspace;

use env::*;
use environment::*;
use helpers::*;
use notification::*;
use pane::*;
use tab::*;
use task::*;
use workspace::*;

use std::pin::Pin;
use std::sync::Arc;

use futures_util::Stream;
use tokio::sync::{broadcast, mpsc, Mutex};
use tonic::{transport, Request, Response, Status, Streaming};

use maal_common::pane_addon::PaneOutputEvent;
use maal_common::proto::maal_service_server::{MaalService, MaalServiceServer};
use maal_common::proto_addon_lifecycle::OutputEvent;
use maal_common::proto::{
    AddTaskRequest, AddTaskResponse, AddonInfo, CreateEnvironmentRequest,
    CreateEnvironmentResponse, CreatePaneRequest, CreatePaneResponse, CreateTabRequest,
    CreateTabResponse, CreateWorkspaceRequest, CreateWorkspaceResponse, DeleteEnvironmentRequest,
    DeleteEnvironmentResponse, DeletePaneRequest, DeletePaneResponse, DeleteTabRequest,
    DeleteTabResponse, DeleteWorkspaceRequest, DeleteWorkspaceResponse, Env as ProtoEnv,
    Event as ProtoEvent, ExecuteAddonCommandRequest, ExecuteAddonCommandResponse,
    GetEnvRequest, GetEnvResponse, GetPaneRequest, GetPaneResponse, GetTaskRequest,
    GetTaskResponse, GetUserInfoRequest, GetUserInfoResponse, GetWorkspaceRequest,
    GetWorkspaceResponse, ListAddonsRequest, ListAddonsResponse, ListEnvRequest, ListEnvResponse,
    ListEnvironmentsRequest, ListEnvironmentsResponse, ListNotificationsRequest,
    ListNotificationsResponse, ListPanesRequest, ListPanesResponse, ListTabsRequest,
    ListTabsResponse, ListTasksRequest, ListTasksResponse, ListWorkspacesRequest,
    ListWorkspacesResponse, MarkNotificationReadRequest, MarkNotificationReadResponse,
    PaneInput, PaneOutput, PushNotificationRequest, PushNotificationResponse,
    ReadNotificationRequest, ReadNotificationResponse, RemoveEnvRequest, RemoveEnvResponse,
    RemoveNotificationRequest, RemoveNotificationResponse, RemoveTaskRequest, RemoveTaskResponse,
    ResolveEnvRequest, ResolveEnvResponse, RunTaskRequest, RunTaskResponse, SetEnvRequest,
    SetEnvResponse, SetFocusRequest, SetFocusResponse, Task as ProtoTask, UpdatePaneRequest,
    UpdatePaneResponse, UpdateTabRequest, UpdateTabResponse, UpdateTaskRequest,
    UpdateTaskResponse, UpdateWorkspaceRequest, UpdateWorkspaceResponse,
    WatchEventsRequest, WatchEventsResponse,
};
use maal_common::types::{self, Pane, Workspace};

use crate::constant::defaults::{DEFAULT_COLS, DEFAULT_HEIGHT_PX, DEFAULT_ROWS, DEFAULT_WIDTH_PX};
use crate::constant::strings::{
    OUTPUT_KIND_DATA, PANE_KIND_TERMINAL, STREAM_KIND_FOCUS, STREAM_KIND_INIT, STREAM_KIND_INPUT,
    STREAM_KIND_RESIZE,
};
use crate::db::Database;
use crate::addon_manager::AddonManager;
use crate::util::time::now_rfc3339;

use serde_json::json;

pub struct MaalServiceImpl {
    db: Arc<Mutex<Database>>,
    addon_manager: Arc<AddonManager>,
    event_tx: broadcast::Sender<ProtoEvent>,
}

type ExecuteAddonCommandStream = Pin<Box<dyn Stream<Item = Result<ExecuteAddonCommandResponse, Status>> + Send>>;

impl MaalServiceImpl {
    pub fn new(db: Arc<Mutex<Database>>, addon_manager: Arc<AddonManager>, event_tx: broadcast::Sender<ProtoEvent>) -> Self {
        Self { db, addon_manager, event_tx }
    }

    fn broadcast_event(&self, event_type: &str, payload: &serde_json::Value) {
        let _ = self.event_tx.send(ProtoEvent {
            event_type: event_type.to_string(),
            payload: payload.to_string(),
            timestamp: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs() as i64,
        });
    }
}

#[tonic::async_trait]
impl MaalService for MaalServiceImpl {
    type ExecuteAddonCommandStream = Pin<Box<dyn Stream<Item = Result<ExecuteAddonCommandResponse, Status>> + Send>>;

    // ── Workspaces ───────────────────────────────────────────────────────

    async fn list_workspaces(
        &self,
        _request: Request<ListWorkspacesRequest>,
    ) -> Result<Response<ListWorkspacesResponse>, Status> {
        let db = self.db.lock().await;
        let workspaces = db.list_workspaces().await.map_err(internal_err)?;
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
        let db = self.db.lock().await;

        let existing = db.list_workspaces().await.map_err(internal_err)?;
        if let Some(ws) = existing.iter().find(|w| w.name == req.name) {
            return Ok(Response::new(CreateWorkspaceResponse {
                workspace: Some(workspace_to_proto(ws.clone())),
            }));
        }

        let mut ws = Workspace::new(req.name);
        ws.cwd = req.cwd;
        ws.icon = req.icon;
        ws.position = existing.len() as u32;

        let ws = db.upsert_workspace(&ws).await.map_err(internal_err)?;

        let event_payload = json!({
            "workspace_id": ws.id,
            "name": ws.name,
            "cwd": ws.cwd,
        });
        self.addon_manager.fire_app_event("workspace_created", &event_payload).await;
        self.broadcast_event("workspace_created", &event_payload);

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
        if let Some(pinned) = req.pinned {
            ws.pinned = pinned;
        }
        if req.active_environment_id.is_some() {
            ws.active_environment_id = req.active_environment_id;
        }
        ws.updated_at = now_rfc3339();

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
        let workspace_id = req.id;
        let db = self.db.lock().await;
        db.delete_workspace(workspace_id).await.map_err(internal_err)?;

        let event_payload = json!({
            "workspace_id": workspace_id,
        });
        self.addon_manager.fire_app_event("workspace_deleted", &event_payload).await;
        self.broadcast_event("workspace_deleted", &event_payload);

        Ok(Response::new(DeleteWorkspaceResponse {}))
    }

    // ── Environments ─────────────────────────────────────────────────────

    async fn list_environments(
        &self,
        request: Request<ListEnvironmentsRequest>,
    ) -> Result<Response<ListEnvironmentsResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let envs = db
            .list_environments(req.workspace_id)
            .await
            .map_err(internal_err)?;
        let proto_envs = envs.into_iter().map(environment_to_proto).collect();
        Ok(Response::new(ListEnvironmentsResponse {
            environments: proto_envs,
        }))
    }

    async fn create_environment(
        &self,
        request: Request<CreateEnvironmentRequest>,
    ) -> Result<Response<CreateEnvironmentResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let env = db
            .create_environment(req.workspace_id, &req.name)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(CreateEnvironmentResponse {
            environment: Some(environment_to_proto(env)),
        }))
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
        let vars = db
            .list_env(req.workspace_id, &req.environment)
            .await
            .map_err(internal_err)?;
        let proto_vars: Vec<ProtoEnv> = vars.into_iter().map(env_to_proto).collect();
        Ok(Response::new(ListEnvResponse { vars: proto_vars }))
    }

    async fn get_env(
        &self,
        request: Request<GetEnvRequest>,
    ) -> Result<Response<GetEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        match db
            .get_env(req.workspace_id, &req.environment, &req.key)
            .await
            .map_err(internal_err)?
        {
            Some(v) => Ok(Response::new(GetEnvResponse {
                var: Some(env_to_proto(v)),
            })),
            None => Err(Status::not_found("env var not found")),
        }
    }

    async fn set_env(
        &self,
        request: Request<SetEnvRequest>,
    ) -> Result<Response<SetEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let var = db
            .set_env(req.workspace_id, &req.environment, &req.key, &req.value)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(SetEnvResponse {
            var: Some(env_to_proto(var)),
        }))
    }

    async fn remove_env(
        &self,
        request: Request<RemoveEnvRequest>,
    ) -> Result<Response<RemoveEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_env(req.workspace_id, &req.environment, &req.key)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(RemoveEnvResponse {}))
    }

    async fn resolve_env(
        &self,
        request: Request<ResolveEnvRequest>,
    ) -> Result<Response<ResolveEnvResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let env_map = db
            .resolve_env(req.workspace_id, &req.environment)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(ResolveEnvResponse { vars: env_map }))
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    async fn list_tasks(
        &self,
        request: Request<ListTasksRequest>,
    ) -> Result<Response<ListTasksResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tasks = db
            .list_tasks(req.workspace_id)
            .await
            .map_err(internal_err)?;
        let proto_tasks: Vec<ProtoTask> = tasks.into_iter().map(task_to_proto).collect();
        Ok(Response::new(ListTasksResponse { tasks: proto_tasks }))
    }

    async fn get_task(
        &self,
        request: Request<GetTaskRequest>,
    ) -> Result<Response<GetTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        match db
            .get_task(req.workspace_id, &req.name)
            .await
            .map_err(internal_err)?
        {
            Some(t) => Ok(Response::new(GetTaskResponse {
                task: Some(task_to_proto(t)),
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
        let task = db
            .upsert_task(
                req.workspace_id,
                &req.name,
                &req.command,
                req.description.as_deref().unwrap_or(""),
                &req.depends,
            )
            .await
            .map_err(internal_err)?;
        Ok(Response::new(AddTaskResponse {
            task: Some(task_to_proto(task)),
        }))
    }

    async fn update_task(
        &self,
        request: Request<UpdateTaskRequest>,
    ) -> Result<Response<UpdateTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        // For update, we need to merge with existing task data
        let existing = db
            .get_task(req.workspace_id, &req.name)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("task not found"))?;
        let command = req.command.as_deref().unwrap_or(&existing.command);
        let description = req.description.as_deref().unwrap_or(&existing.description);
        let depends = if req.depends.is_empty() {
            &existing.depends
        } else {
            &req.depends
        };
        let task = db
            .upsert_task(req.workspace_id, &req.name, command, description, depends)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(UpdateTaskResponse {
            task: Some(task_to_proto(task)),
        }))
    }

    async fn remove_task(
        &self,
        request: Request<RemoveTaskRequest>,
    ) -> Result<Response<RemoveTaskResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        db.remove_task(req.workspace_id, &req.name)
            .await
            .map_err(internal_err)?;
        Ok(Response::new(RemoveTaskResponse {}))
    }

    async fn run_task(
        &self,
        request: Request<RunTaskRequest>,
    ) -> Result<Response<RunTaskResponse>, Status> {
        let req = request.into_inner();
        let task_cwd = {
            let db = self.db.lock().await;
            db.get_task_cwd(req.workspace_id)
                .await
                .map_err(internal_err)?
                .ok_or_else(|| Status::invalid_argument("workspace has no cwd set"))?
        };
        let task = {
            let db = self.db.lock().await;
            db.get_task(req.workspace_id, &req.name)
                .await
                .map_err(internal_err)?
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
            db.list_panes(req.workspace_id)
                .await
                .map_err(internal_err)?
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
        pane.collection = req.collection;
        if let Some(extra_str) = req.extra {
            if let Ok(extra_val) = serde_json::from_str(&extra_str) {
                pane.extra = extra_val;
            }
        }

        let db = self.db.lock().await;
        let pane = db.upsert_pane(&pane).await.map_err(internal_err)?;

        let event_payload = json!({
            "pane_id": pane.id,
            "tab_id": pane.tab_id,
            "kind": pane.kind,
            "name": pane.name,
        });
        self.addon_manager.fire_app_event("pane_created", &event_payload).await;
        self.broadcast_event("pane_created", &event_payload);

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
        let mut pane = {
            let db = self.db.lock().await;
            db.get_pane(req.id)
                .await
                .map_err(internal_err)?
                .ok_or_else(|| Status::not_found("pane not found"))?
        };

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
                "success" => types::PaneStatus::Success,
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
        if req.collection.is_some() {
            pane.collection = req.collection;
        }
        pane.updated_at = now_rfc3339();

        let new_status = pane.status.to_string();
        let pane_id = pane.id;
        let pane = {
            let db = self.db.lock().await;
            db.upsert_pane(&pane).await.map_err(internal_err)?
        };

        let event_payload = json!({
            "pane_id": pane_id,
            "tab_id": pane.tab_id,
            "kind": pane.kind,
            "name": pane.name,
            "status": new_status,
        });
        self.addon_manager.fire_app_event("pane_updated", &event_payload).await;
        self.broadcast_event("pane_updated", &event_payload);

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

        let pane_kind = {
            let db_lock = self.db.lock().await;
            match db_lock.get_pane(pane_id).await {
                Ok(Some(pane)) => pane.kind,
                _ => PANE_KIND_TERMINAL.to_string(),
            }
        };

        let _ = self.addon_manager.on_destroy(&pane_kind, pane_id, "user").await;

        {
            let db_lock = self.db.lock().await;
            db_lock.delete_pane(pane_id).await.map_err(internal_err)?;
        }

        let event_payload = json!({
            "pane_id": pane_id,
        });
        self.addon_manager.fire_app_event("pane_deleted", &event_payload).await;
        self.broadcast_event("pane_deleted", &event_payload);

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
        let tab = db
            .create_tab(req.workspace_id, &req.name, req.icon.as_deref())
            .await
            .map_err(internal_err)?;

        let event_payload = json!({
            "tab_id": tab.id,
            "workspace_id": tab.workspace_id,
            "name": tab.name,
        });
        self.addon_manager.fire_app_event("tab_created", &event_payload).await;
        self.broadcast_event("tab_created", &event_payload);

        Ok(Response::new(CreateTabResponse {
            tab: Some(tab_to_proto(tab)),
        }))
    }

    async fn update_tab(
        &self,
        request: Request<UpdateTabRequest>,
    ) -> Result<Response<UpdateTabResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let tab = db
            .update_tab(
                req.id,
                req.name.as_deref(),
                req.icon.as_deref(),
                req.position,
                req.pinned,
            )
            .await
            .map_err(internal_err)?;

        let event_payload = json!({
            "tab_id": tab.id,
            "workspace_id": tab.workspace_id,
            "name": tab.name,
        });
        self.addon_manager.fire_app_event("tab_updated", &event_payload).await;
        self.broadcast_event("tab_updated", &event_payload);

        Ok(Response::new(UpdateTabResponse {
            tab: Some(tab_to_proto(tab)),
        }))
    }

    async fn delete_tab(
        &self,
        request: Request<DeleteTabRequest>,
    ) -> Result<Response<DeleteTabResponse>, Status> {
        let req = request.into_inner();
        let tab_id = req.id;

        // Clean up addon sessions for all panes in this tab
        let workspace_id = {
            let db_lock = self.db.lock().await;
            if let Ok(panes) = db_lock.list_panes_by_tab(tab_id).await {
                for pane in panes {
                    let _ = self.addon_manager.on_destroy(&pane.kind, pane.id, "user").await;
                    self.addon_manager.deactivate_session(&pane.kind, pane.id).await;
                }
            }
            // Get workspace_id before deleting
            match db_lock.get_tab(tab_id).await {
                Ok(Some(tab)) => tab.workspace_id,
                _ => 0,
            }
        };

        // Delete tab (and workspace if last tab)
        {
            let db_lock = self.db.lock().await;
            db_lock.delete_tab(tab_id).await.map_err(internal_err)?;
        }

        let event_payload = json!({
            "tab_id": tab_id,
            "workspace_id": workspace_id,
        });
        self.addon_manager.fire_app_event("tab_deleted", &event_payload).await;
        self.broadcast_event("tab_deleted", &event_payload);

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

        let addon_manager = self.addon_manager.clone();
        let db = self.db.clone();

        tokio::spawn(async move {
            let mut pane_id: Option<i32> = None;
            let mut pane_name: Option<String> = None;
            let mut output_stream: Option<tonic::Streaming<OutputEvent>> = None;

            loop {
                tokio::select! {
                    msg = input_stream.message() => {
                        match msg {
                            Ok(Some(input)) => {
                                let kind = input.kind.as_str();
                                let data = &input.data;

                                match kind {
                                    STREAM_KIND_INIT => {
                                        let pid: i32 = input.pane_id;

                                        let init: serde_json::Value = if !data.is_empty() {
                                            serde_json::from_slice(data).unwrap_or(serde_json::Value::Null)
                                        } else {
                                            serde_json::Value::Null
                                        };

                                        let (pane_name_str, pane_cwd) = {
                                            let db_lock = db.lock().await;
                                            let kind = match db_lock.get_pane(pid).await {
                                                Ok(Some(pane)) => pane.kind,
                                                _ => PANE_KIND_TERMINAL.to_string(),
                                            };
                                            let cwd = db_lock.get_pane_cwd(pid).await.unwrap_or(None);
                                            (kind, cwd)
                                        };
                                        pane_name = Some(pane_name_str.clone());
                                        pane_id = Some(pid);

                                        // Route to on_create (new session) or on_attach (existing session)
                                        let has_session = addon_manager.has_session(&pane_name_str, pid).await;
                                        if has_session {
                                            tracing::info!("StreamPane init: attaching to existing session for pane {}", pid);
                                            if let Err(e) = addon_manager.on_attach(
                                                pid, 0, 0, &init.to_string(), &pane_name_str,
                                            ).await {
                                                tracing::warn!("on_attach failed for pane {}: {}", pid, e);
                                            }
                                        } else {
                                            let cwd_str = pane_cwd.as_deref().unwrap_or("");
                                            match addon_manager.on_create(
                                                pid, 0, 0, Some(cwd_str), &init.to_string(), &pane_name_str,
                                            ).await {
                                                Ok((_extra, collection)) => {
                                                    if let Some(ref collection) = collection {
                                                        let db_lock = db.lock().await;
                                                        if let Err(e) = db_lock.set_pane_collection(pid, Some(collection)).await {
                                                            tracing::warn!("failed to set collection for pane {}: {}", pid, e);
                                                        }
                                                    }
                                                }
                                                Err(e) => {
                                                    tracing::warn!("on_create failed for pane {}: {}", pid, e);
                                                }
                                            }
                                        }

                                        match addon_manager.init_stream(&pane_name_str, pid).await {
                                            Ok((_tx, stream)) => {
                                                output_stream = Some(stream);
                                            }
                                            Err(e) => {
                                                let _ = output_tx.send(Err(Status::internal(e.to_string()))).await;
                                                break;
                                            }
                                        }
                                    }
                                    STREAM_KIND_INPUT => {
                                        if let Some(pid) = pane_id {
                                            let name_str = pane_name.as_deref().unwrap_or(PANE_KIND_TERMINAL);
                                            if let Err(e) = addon_manager.write_input(name_str, pid, data).await {
                                                let _ = output_tx.send(Err(
                                                    Status::internal(format!("write failed: {e}"))
                                                )).await;
                                                break;
                                            }
                                        }
                                    }
                                    STREAM_KIND_RESIZE => {
                                        if let Some(pid) = pane_id {
                                            let name_str = pane_name.as_deref().unwrap_or(PANE_KIND_TERMINAL);
                                            if let Ok(resize) = serde_json::from_slice::<serde_json::Value>(data) {
                                                let cols = resize.get("cols").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_COLS as u64) as u16;
                                                let rows = resize.get("rows").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_ROWS as u64) as u16;
                                                let width_px = resize.get("width_px").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_WIDTH_PX as u64) as u16;
                                                let height_px = resize.get("height_px").and_then(|v| v.as_u64()).unwrap_or(DEFAULT_HEIGHT_PX as u64) as u16;
                                                let _ = addon_manager.on_resize(
                                                    name_str, pid,
                                                    cols, rows, width_px, height_px,
                                                ).await;
                                            }
                                        }
                                    }
                                    STREAM_KIND_FOCUS => {
                                        if let Some(pid) = pane_id {
                                            let name_str = pane_name.as_deref().unwrap_or(PANE_KIND_TERMINAL);
                                            let _ = addon_manager.on_focus(name_str, pid).await;
                                        }
                                    }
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

                    result = async_output_read(&mut output_stream) => {
                        match result {
                            Some(Ok(event)) => {
                                let pid = pane_id.unwrap_or(0);
                                if !event.data.is_empty() {
                                    let _ = output_tx.send(Ok(PaneOutput {
                                        pane_id: pid,
                                        data: event.data,
                                        kind: OUTPUT_KIND_DATA.to_string(),
                                    })).await;
                                }
                                if event.exited {
                                    let _ = output_tx.send(Ok(PaneOutput {
                                        pane_id: pid,
                                        data: Vec::new(),
                                        kind: "exit".to_string(),
                                    })).await;

                                    let name_str = pane_name.as_deref().unwrap_or("terminal");
                                    addon_manager.deactivate_session(name_str, pid).await;
                                    let _ = addon_manager.on_destroy(name_str, pid, "exit").await;
                                    break;
                                }
                            }
                            Some(Err(e)) => {
                                tracing::warn!("Addon output error: {e}");
                                break;
                            }
                            None => {
                                // Stream ended
                                break;
                            }
                        }
                    }
                }
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(output_rx);
        Ok(Response::new(Box::pin(stream)))
    }

    // ── Notifications ─────────────────────────────────────────────────────

    async fn push_notification(
        &self,
        request: Request<PushNotificationRequest>,
    ) -> Result<Response<PushNotificationResponse>, Status> {
        let req = request.into_inner();
        let notification = {
            let db = self.db.lock().await;
            db.push_notification(
                &req.title,
                &req.body,
                &req.level,
                &req.source,
                &req.scope_type,
                req.scope_id,
            )
            .await
            .map_err(internal_err)?
        };

        self.addon_manager.fire_app_event("notification", &json!({
            "title": notification.title,
            "body": notification.body,
            "level": notification.level,
            "source": notification.source,
        })).await;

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
        let notifications = db
            .list_notifications(req.scope_type.as_deref(), req.scope_id, req.unread_only)
            .await
            .map_err(internal_err)?;
        let items = notifications
            .into_iter()
            .map(notification_to_proto)
            .collect();
        Ok(Response::new(ListNotificationsResponse {
            notifications: items,
        }))
    }

    async fn read_notification(
        &self,
        request: Request<ReadNotificationRequest>,
    ) -> Result<Response<ReadNotificationResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let notification = db
            .get_notification(req.id)
            .await
            .map_err(internal_err)?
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
        db.mark_notification_read(req.id)
            .await
            .map_err(internal_err)?;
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
        let user = db
            .get_user(&req.uuid)
            .await
            .map_err(internal_err)?
            .ok_or_else(|| Status::not_found("user not found"))?;
        Ok(Response::new(GetUserInfoResponse {
            uuid: user.uuid,
            username: user.username,
            focused_workspace_id: user.focused_workspace_id,
            focused_tab_id: user.focused_tab_id,
            focused_pane_id: user.focused_pane_id,
        }))
    }

    async fn set_focus(
        &self,
        request: Request<SetFocusRequest>,
    ) -> Result<Response<SetFocusResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        // Use a default user UUID for single-user mode
        let user_uuid = "00000000-0000-0000-0000-000000000000";
        if let Some(ws_id) = req.focused_workspace_id {
            db.set_focused_workspace(user_uuid, Some(ws_id)).await.map_err(internal_err)?;
        }
        if let Some(tab_id) = req.focused_tab_id {
            db.set_focused_tab(user_uuid, Some(tab_id)).await.map_err(internal_err)?;
        }
        if let Some(pane_id) = req.focused_pane_id {
            db.set_focused_pane(user_uuid, Some(pane_id)).await.map_err(internal_err)?;
        }
        Ok(Response::new(SetFocusResponse { ok: true }))
    }

    // ── Command Addon ─────────────────────────────────────────────────────

    async fn execute_addon_command(
        &self,
        request: Request<ExecuteAddonCommandRequest>,
    ) -> Result<Response<Self::ExecuteAddonCommandStream>, Status> {
        let req = request.into_inner();
        let pane_id = req.pane_id.unwrap_or(0);

        let mut stream = self
            .addon_manager
            .execute_addon_command(
                &req.addon_id,
                &req.command,
                req.params.as_bytes(),
                if req.pane.is_empty() { None } else { Some(req.pane.as_str()) },
                if pane_id == 0 { None } else { Some(pane_id) },
            )
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        let (tx, rx) = mpsc::channel(64);

        tokio::spawn(async move {
            while let Some(result) = stream.message().await.transpose() {
                match result {
                    Ok(cmd_resp) => {
                        let resp = ExecuteAddonCommandResponse {
                            is_final: cmd_resp.is_final,
                            result: String::from_utf8_lossy(&cmd_resp.payload).to_string(),
                            error: cmd_resp.error,
                        };
                        if tx.send(Ok(resp)).await.is_err() {
                            break;
                        }
                        if cmd_resp.is_final {
                            break;
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e)).await;
                        break;
                    }
                }
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }

    type WatchEventsStream = Pin<Box<dyn Stream<Item = Result<WatchEventsResponse, Status>> + Send>>;

    async fn watch_events(
        &self,
        _request: Request<WatchEventsRequest>,
    ) -> Result<Response<Self::WatchEventsStream>, Status> {
        let mut rx = self.event_tx.subscribe();
        let (tx, output_rx) = mpsc::channel(64);

        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(event) => {
                        let resp = WatchEventsResponse {
                            event: Some(event),
                        };
                        if tx.send(Ok(resp)).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        continue;
                    }
                    Err(broadcast::error::RecvError::Closed) => {
                        break;
                    }
                }
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(output_rx);
        Ok(Response::new(Box::pin(stream)))
    }

    async fn list_addons(
        &self,
        _request: Request<ListAddonsRequest>,
    ) -> Result<Response<ListAddonsResponse>, Status> {
        let addons = self
            .addon_manager
            .list_addons()
            .into_iter()
            .map(|a| {
                let commands = a.commands.into_iter().map(|c| {
                    maal_common::proto::CommandInfo {
                        name: c.name,
                        description: c.description,
                        pane: c.pane,
                    }
                }).collect();
                let collections = a.collections.into_iter().map(|(id, name)| {
                    maal_common::proto::CollectionInfo {
                        id,
                        name,
                    }
                }).collect();
                AddonInfo {
                    id: a.id,
                    name: a.name,
                    version: a.version,
                    description: a.description,
                    author: a.author,
                    commands,
                    collections,
                    panes: a.panes,
                    events: a.events.into_iter().map(|e| {
                        maal_common::proto::EventInfo {
                            r#type: e.event_type,
                        }
                    }).collect(),
                }
            })
            .collect();

        Ok(Response::new(ListAddonsResponse { addons }))
    }
}

// ── Async broadcast read helper ────────────────────────────────────────────

async fn async_output_read(
    rx: &mut Option<tonic::Streaming<OutputEvent>>,
) -> Option<Result<OutputEvent, tonic::Status>> {
    match rx {
        Some(stream) => stream.message().await.transpose(),
        None => std::future::pending().await,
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

// ── Server startup ──────────────────────────────────────────────────────────

pub async fn serve(
    db: Arc<Mutex<Database>>,
    addon_manager: Arc<AddonManager>,
    addr: &str,
    event_tx: broadcast::Sender<ProtoEvent>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = addr.parse()?;
    let svc = MaalServiceServer::new(MaalServiceImpl::new(db.clone(), addon_manager.clone(), event_tx));
    tracing::info!("gRPC server listening on {}", addr);

    let server = transport::Server::builder().add_service(svc).serve(addr);
    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    tokio::select! {
        result = server => { result?; }
        _ = tokio::signal::ctrl_c() => {
            tracing::info!("Shutting down (SIGINT)...");
            // Note: shutdown is handled in start.rs after serve returns
        }
        _ = sigterm.recv() => {
            tracing::info!("Shutting down (SIGTERM)...");
            // Note: shutdown is handled in start.rs after serve returns
        }
    }
    Ok(())
}

pub async fn serve_admin(
    db: Arc<Mutex<Database>>,
    socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let listener = tokio::net::UnixListener::bind(socket_path)?;
    tracing::info!("Admin socket listening on {}", socket_path);

    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);
    let svc = admin::AdminServiceImpl::new(db).into_server();

    transport::Server::builder()
        .add_service(svc)
        .serve_with_incoming(stream)
        .await?;

    Ok(())
}

pub async fn serve_addon_db(
    service: crate::grpc::addon_db::AddonDbServiceImpl,
    socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let listener = tokio::net::UnixListener::bind(socket_path)?;
    tracing::info!("AddonDb socket listening on {}", socket_path);

    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);
    let svc = service.into_service();

    transport::Server::builder()
        .add_service(svc)
        .serve_with_incoming(stream)
        .await?;

    Ok(())
}
