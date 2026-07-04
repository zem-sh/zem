pub(crate) mod admin;
pub(crate) mod addon_db;
mod addon;
mod context;
mod variable;
mod environment;
mod events;
mod helpers;
mod notification;
mod pane;
mod tab;
mod task;
mod user;
mod workspace;

use context::ServiceContext;

use std::pin::Pin;
use std::sync::Arc;

use futures_util::Stream;
use tokio::sync::{broadcast, Mutex};
use tonic::{transport, Request, Response, Status, Streaming};

use crate::proto::zem_service_server::{ZemService, ZemServiceServer};
use crate::proto::{
    ExecuteAddonCommandRequest, GetUserInfoRequest, ListAddonsRequest, PaneInput, PaneOutput,
    SetFocusRequest, WatchEventsRequest, WatchEventsResponse,
};
use crate::proto::Event;

use crate::addon_manager::AddonManager;
use crate::db::Database;

pub struct ZemServiceImpl {
    db: Arc<Mutex<Database>>,
    addon_manager: Arc<AddonManager>,
    event_tx: broadcast::Sender<Event>,
}

impl ZemServiceImpl {
    pub fn new(
        db: Arc<Mutex<Database>>,
        addon_manager: Arc<AddonManager>,
        event_tx: broadcast::Sender<Event>,
    ) -> Self {
        Self {
            db,
            addon_manager,
            event_tx,
        }
    }
}

impl ServiceContext for ZemServiceImpl {
    fn db(&self) -> &Arc<Mutex<Database>> {
        &self.db
    }

    fn addon_manager(&self) -> &Arc<AddonManager> {
        &self.addon_manager
    }

    fn event_tx(&self) -> &broadcast::Sender<Event> {
        &self.event_tx
    }
}

#[tonic::async_trait]
impl ZemService for ZemServiceImpl {
    type ExecuteAddonCommandStream =
        Pin<Box<dyn Stream<Item = Result<crate::proto::ExecuteAddonCommandResponse, Status>> + Send>>;
    type StreamPaneStream =
        Pin<Box<dyn Stream<Item = Result<PaneOutput, Status>> + Send>>;
    type WatchEventsStream =
        Pin<Box<dyn Stream<Item = Result<WatchEventsResponse, Status>> + Send>>;

    // ── Workspaces ───────────────────────────────────────────────────────

    async fn list_workspaces(&self, request: Request<crate::proto::ListWorkspacesRequest>) -> Result<Response<crate::proto::ListWorkspacesResponse>, Status> { workspace::list_workspaces(self, request).await }
    async fn create_workspace(&self, request: Request<crate::proto::CreateWorkspaceRequest>) -> Result<Response<crate::proto::CreateWorkspaceResponse>, Status> { workspace::create_workspace(self, request).await }
    async fn get_workspace(&self, request: Request<crate::proto::GetWorkspaceRequest>) -> Result<Response<crate::proto::GetWorkspaceResponse>, Status> { workspace::get_workspace(self, request).await }
    async fn update_workspace(&self, request: Request<crate::proto::UpdateWorkspaceRequest>) -> Result<Response<crate::proto::UpdateWorkspaceResponse>, Status> { workspace::update_workspace(self, request).await }
    async fn delete_workspace(&self, request: Request<crate::proto::DeleteWorkspaceRequest>) -> Result<Response<crate::proto::DeleteWorkspaceResponse>, Status> { workspace::delete_workspace(self, request).await }

    // ── Environments ─────────────────────────────────────────────────────

    async fn list_environments(&self, request: Request<crate::proto::ListEnvironmentsRequest>) -> Result<Response<crate::proto::ListEnvironmentsResponse>, Status> { environment::list_environments(self, request).await }
    async fn create_environment(&self, request: Request<crate::proto::CreateEnvironmentRequest>) -> Result<Response<crate::proto::CreateEnvironmentResponse>, Status> { environment::create_environment(self, request).await }
    async fn delete_environment(&self, request: Request<crate::proto::DeleteEnvironmentRequest>) -> Result<Response<crate::proto::DeleteEnvironmentResponse>, Status> { environment::delete_environment(self, request).await }

    // ── Variables ──────────────────────────────────────────────────────────

    async fn list_variable(&self, request: Request<crate::proto::ListVariableRequest>) -> Result<Response<crate::proto::ListVariableResponse>, Status> { variable::list_variable(self, request).await }
    async fn get_variable(&self, request: Request<crate::proto::GetVariableRequest>) -> Result<Response<crate::proto::GetVariableResponse>, Status> { variable::get_variable(self, request).await }
    async fn set_variable(&self, request: Request<crate::proto::SetVariableRequest>) -> Result<Response<crate::proto::SetVariableResponse>, Status> { variable::set_variable(self, request).await }
    async fn remove_variable(&self, request: Request<crate::proto::RemoveVariableRequest>) -> Result<Response<crate::proto::RemoveVariableResponse>, Status> { variable::remove_variable(self, request).await }
    async fn resolve_variable(&self, request: Request<crate::proto::ResolveVariableRequest>) -> Result<Response<crate::proto::ResolveVariableResponse>, Status> { variable::resolve_variable(self, request).await }

    // ── Tasks ────────────────────────────────────────────────────────────

    async fn list_tasks(&self, request: Request<crate::proto::ListTasksRequest>) -> Result<Response<crate::proto::ListTasksResponse>, Status> { task::list_tasks(self, request).await }
    async fn get_task(&self, request: Request<crate::proto::GetTaskRequest>) -> Result<Response<crate::proto::GetTaskResponse>, Status> { task::get_task(self, request).await }
    async fn add_task(&self, request: Request<crate::proto::AddTaskRequest>) -> Result<Response<crate::proto::AddTaskResponse>, Status> { task::add_task(self, request).await }
    async fn update_task(&self, request: Request<crate::proto::UpdateTaskRequest>) -> Result<Response<crate::proto::UpdateTaskResponse>, Status> { task::update_task(self, request).await }
    async fn remove_task(&self, request: Request<crate::proto::RemoveTaskRequest>) -> Result<Response<crate::proto::RemoveTaskResponse>, Status> { task::remove_task(self, request).await }
    async fn run_task(&self, request: Request<crate::proto::RunTaskRequest>) -> Result<Response<crate::proto::RunTaskResponse>, Status> { task::run_task(self, request).await }

    // ── Panes ────────────────────────────────────────────────────────────

    async fn list_panes(&self, request: Request<crate::proto::ListPanesRequest>) -> Result<Response<crate::proto::ListPanesResponse>, Status> { pane::list_panes(self, request).await }
    async fn create_pane(&self, request: Request<crate::proto::CreatePaneRequest>) -> Result<Response<crate::proto::CreatePaneResponse>, Status> { pane::create_pane(self, request).await }
    async fn get_pane(&self, request: Request<crate::proto::GetPaneRequest>) -> Result<Response<crate::proto::GetPaneResponse>, Status> { pane::get_pane(self, request).await }
    async fn update_pane(&self, request: Request<crate::proto::UpdatePaneRequest>) -> Result<Response<crate::proto::UpdatePaneResponse>, Status> { pane::update_pane(self, request).await }
    async fn delete_pane(&self, request: Request<crate::proto::DeletePaneRequest>) -> Result<Response<crate::proto::DeletePaneResponse>, Status> { pane::delete_pane(self, request).await }

    async fn stream_pane(&self, request: Request<Streaming<PaneInput>>) -> Result<Response<Self::StreamPaneStream>, Status> {
        pane::stream_pane(self, request).await
    }

    // ── Tabs ────────────────────────────────────────────────────────────

    async fn list_tabs(&self, request: Request<crate::proto::ListTabsRequest>) -> Result<Response<crate::proto::ListTabsResponse>, Status> { tab::list_tabs(self, request).await }
    async fn create_tab(&self, request: Request<crate::proto::CreateTabRequest>) -> Result<Response<crate::proto::CreateTabResponse>, Status> { tab::create_tab(self, request).await }
    async fn update_tab(&self, request: Request<crate::proto::UpdateTabRequest>) -> Result<Response<crate::proto::UpdateTabResponse>, Status> { tab::update_tab(self, request).await }
    async fn delete_tab(&self, request: Request<crate::proto::DeleteTabRequest>) -> Result<Response<crate::proto::DeleteTabResponse>, Status> { tab::delete_tab(self, request).await }

    // ── Notifications ─────────────────────────────────────────────────────

    async fn push_notification(&self, request: Request<crate::proto::PushNotificationRequest>) -> Result<Response<crate::proto::PushNotificationResponse>, Status> { notification::push_notification(self, request).await }
    async fn list_notifications(&self, request: Request<crate::proto::ListNotificationsRequest>) -> Result<Response<crate::proto::ListNotificationsResponse>, Status> { notification::list_notifications(self, request).await }
    async fn read_notification(&self, request: Request<crate::proto::ReadNotificationRequest>) -> Result<Response<crate::proto::ReadNotificationResponse>, Status> { notification::read_notification(self, request).await }
    async fn mark_notification_read(&self, request: Request<crate::proto::MarkNotificationReadRequest>) -> Result<Response<crate::proto::MarkNotificationReadResponse>, Status> { notification::mark_notification_read(self, request).await }
    async fn remove_notification(&self, request: Request<crate::proto::RemoveNotificationRequest>) -> Result<Response<crate::proto::RemoveNotificationResponse>, Status> { notification::remove_notification(self, request).await }

    // ── User Info ─────────────────────────────────────────────────────────

    async fn get_user_info(&self, request: Request<GetUserInfoRequest>) -> Result<Response<crate::proto::GetUserInfoResponse>, Status> { user::get_user_info(self, request).await }
    async fn set_focus(&self, request: Request<SetFocusRequest>) -> Result<Response<crate::proto::SetFocusResponse>, Status> { user::set_focus(self, request).await }

    // ── Addon ─────────────────────────────────────────────────────────────

    async fn execute_addon_command(&self, request: Request<ExecuteAddonCommandRequest>) -> Result<Response<Self::ExecuteAddonCommandStream>, Status> {
        addon::execute_addon_command(self, request).await
    }

    async fn list_addons(&self, request: Request<ListAddonsRequest>) -> Result<Response<crate::proto::ListAddonsResponse>, Status> { addon::list_addons(self, request).await }

    // ── Events ────────────────────────────────────────────────────────────

    async fn watch_events(&self, request: Request<WatchEventsRequest>) -> Result<Response<Self::WatchEventsStream>, Status> {
        events::watch_events(&self.event_tx, request).await
    }
}

// ── Server startup ──────────────────────────────────────────────────────────

pub async fn serve(
    db: Arc<Mutex<Database>>,
    addon_manager: Arc<AddonManager>,
    addr: &str,
    event_tx: broadcast::Sender<Event>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = addr.parse()?;
    let svc = ZemServiceServer::new(ZemServiceImpl::new(db.clone(), addon_manager.clone(), event_tx));
    tracing::info!("gRPC server listening on {}", addr);

    let server = transport::Server::builder().add_service(svc).serve(addr);
    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    tokio::select! {
        result = server => { result?; }
        _ = tokio::signal::ctrl_c() => {
            tracing::info!("Shutting down (SIGINT)...");
        }
        _ = sigterm.recv() => {
            tracing::info!("Shutting down (SIGTERM)...");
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
