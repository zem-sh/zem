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
mod session;
mod tab;
mod task;
mod user;
mod workspace;

use context::ServiceContext;

use std::sync::Arc;

use tokio::sync::broadcast;
use connectrpc::{Router, ServiceRequest, ServiceStream, RequestContext};

use crate::db::Database;
use crate::addon_manager::AddonManager;
use crate::zem::{Event, ZemService};

pub struct ZemServiceImpl {
    db: Arc<Database>,
    addon_manager: Arc<AddonManager>,
    event_tx: broadcast::Sender<Event>,
}

impl ZemServiceImpl {
    pub fn new(
        db: Arc<Database>,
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
    fn db(&self) -> &Arc<Database> {
        &self.db
    }

    fn addon_manager(&self) -> &Arc<AddonManager> {
        &self.addon_manager
    }

    fn event_tx(&self) -> &broadcast::Sender<Event> {
        &self.event_tx
    }
}

impl ZemService for ZemServiceImpl {
    // ── Workspaces ───────────────────────────────────────────────────────

    fn list_workspaces<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListWorkspacesRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListWorkspacesResponse>> + Send {
        async move { workspace::list_workspaces(self, request).await }
    }
    fn create_workspace<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::CreateWorkspaceRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::CreateWorkspaceResponse>> + Send {
        async move { workspace::create_workspace(self, request).await }
    }
    fn get_workspace<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetWorkspaceRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetWorkspaceResponse>> + Send {
        async move { workspace::get_workspace(self, request).await }
    }
    fn update_workspace<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::UpdateWorkspaceRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::UpdateWorkspaceResponse>> + Send {
        async move { workspace::update_workspace(self, request).await }
    }
    fn delete_workspace<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::DeleteWorkspaceRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::DeleteWorkspaceResponse>> + Send {
        async move { workspace::delete_workspace(self, request).await }
    }

    // ── Environments ─────────────────────────────────────────────────────

    fn list_environments<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListEnvironmentsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListEnvironmentsResponse>> + Send {
        async move { environment::list_environments(self, request).await }
    }
    fn create_environment<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::CreateEnvironmentRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::CreateEnvironmentResponse>> + Send {
        async move { environment::create_environment(self, request).await }
    }
    fn delete_environment<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::DeleteEnvironmentRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::DeleteEnvironmentResponse>> + Send {
        async move { environment::delete_environment(self, request).await }
    }

    // ── Variables ──────────────────────────────────────────────────────────

    fn list_variable<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListVariableRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListVariableResponse>> + Send {
        async move { variable::list_variable(self, request).await }
    }
    fn get_variable<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetVariableRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetVariableResponse>> + Send {
        async move { variable::get_variable(self, request).await }
    }
    fn set_variable<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::SetVariableRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::SetVariableResponse>> + Send {
        async move { variable::set_variable(self, request).await }
    }
    fn remove_variable<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::RemoveVariableRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::RemoveVariableResponse>> + Send {
        async move { variable::remove_variable(self, request).await }
    }
    fn resolve_variable<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ResolveVariableRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ResolveVariableResponse>> + Send {
        async move { variable::resolve_variable(self, request).await }
    }

    // ── Tasks ────────────────────────────────────────────────────────────

    fn list_tasks<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListTasksRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListTasksResponse>> + Send {
        async move { task::list_tasks(self, request).await }
    }
    fn get_task<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetTaskRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetTaskResponse>> + Send {
        async move { task::get_task(self, request).await }
    }
    fn add_task<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::AddTaskRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::AddTaskResponse>> + Send {
        async move { task::add_task(self, request).await }
    }
    fn update_task<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::UpdateTaskRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::UpdateTaskResponse>> + Send {
        async move { task::update_task(self, request).await }
    }
    fn remove_task<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::RemoveTaskRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::RemoveTaskResponse>> + Send {
        async move { task::remove_task(self, request).await }
    }
    fn run_task<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::RunTaskRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::RunTaskResponse>> + Send {
        async move { task::run_task(self, request).await }
    }

    fn stream_task(
        &self,
        _ctx: RequestContext,
        request: connectrpc::InboundStream<crate::zem::TaskInput>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<ServiceStream<crate::zem::TaskOutput>>> + Send {
        async move { task::stream_task(self, request).await }
    }

    fn list_task_runs<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListTaskRunsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListTaskRunsResponse>> + Send {
        async move { task::list_task_runs(self, request).await }
    }

    fn get_task_run<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetTaskRunRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetTaskRunResponse>> + Send {
        async move { task::get_task_run(self, request).await }
    }

    // ── Panes ────────────────────────────────────────────────────────────

    fn list_panes<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListPanesRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListPanesResponse>> + Send {
        async move { pane::list_panes(self, request).await }
    }
    fn create_pane<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::CreatePaneRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::CreatePaneResponse>> + Send {
        async move { pane::create_pane(self, request).await }
    }
    fn get_pane<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetPaneRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetPaneResponse>> + Send {
        async move { pane::get_pane(self, request).await }
    }
    fn update_pane<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::UpdatePaneRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::UpdatePaneResponse>> + Send {
        async move { pane::update_pane(self, request).await }
    }
    fn delete_pane<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::DeletePaneRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::DeletePaneResponse>> + Send {
        async move { pane::delete_pane(self, request).await }
    }

    fn stream_pane(
        &self,
        _ctx: RequestContext,
        request: connectrpc::InboundStream<crate::zem::PaneInput>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<ServiceStream<crate::zem::PaneOutput>>> + Send {
        async move { pane::stream_pane(self, request).await }
    }

    // ── Tabs ────────────────────────────────────────────────────────────

    fn list_tabs<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListTabsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListTabsResponse>> + Send {
        async move { tab::list_tabs(self, request).await }
    }
    fn create_tab<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::CreateTabRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::CreateTabResponse>> + Send {
        async move { tab::create_tab(self, request).await }
    }
    fn update_tab<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::UpdateTabRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::UpdateTabResponse>> + Send {
        async move { tab::update_tab(self, request).await }
    }
    fn delete_tab<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::DeleteTabRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::DeleteTabResponse>> + Send {
        async move { tab::delete_tab(self, request).await }
    }

    // ── Notifications ─────────────────────────────────────────────────────

    fn push_notification<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::PushNotificationRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::PushNotificationResponse>> + Send {
        async move { notification::push_notification(self, request).await }
    }
    fn list_notifications<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListNotificationsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListNotificationsResponse>> + Send {
        async move { notification::list_notifications(self, request).await }
    }
    fn read_notification<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ReadNotificationRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ReadNotificationResponse>> + Send {
        async move { notification::read_notification(self, request).await }
    }
    fn mark_notification_read<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::MarkNotificationReadRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::MarkNotificationReadResponse>> + Send {
        async move { notification::mark_notification_read(self, request).await }
    }
    fn remove_notification<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::RemoveNotificationRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::RemoveNotificationResponse>> + Send {
        async move { notification::remove_notification(self, request).await }
    }

    // ── User Info ─────────────────────────────────────────────────────────

    fn get_user_info<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetUserInfoRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetUserInfoResponse>> + Send {
        async move { user::get_user_info(self, request).await }
    }
    fn set_focus<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::SetFocusRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::SetFocusResponse>> + Send {
        async move { user::set_focus(self, request).await }
    }

    // ── Sessions ──────────────────────────────────────────────────────────

    fn create_session<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::CreateSessionRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::CreateSessionResponse>> + Send {
        async move { session::create_session(self, request).await }
    }
    fn get_session<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::GetSessionRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::GetSessionResponse>> + Send {
        async move { session::get_session(self, request).await }
    }
    fn list_sessions<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListSessionsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListSessionsResponse>> + Send {
        async move { session::list_sessions(self, request).await }
    }
    fn delete_session<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::DeleteSessionRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::DeleteSessionResponse>> + Send {
        async move { session::delete_session(self, request).await }
    }
    fn rename_session<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::RenameSessionRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::RenameSessionResponse>> + Send {
        async move { session::rename_session(self, request).await }
    }
    fn set_session_focus<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::SetSessionFocusRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::SetSessionFocusResponse>> + Send {
        async move { session::set_session_focus(self, request).await }
    }
    fn lock_session<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::LockSessionRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::LockSessionResponse>> + Send {
        async move { session::lock_session(self, request).await }
    }
    fn unlock_session<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::UnlockSessionRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::UnlockSessionResponse>> + Send {
        async move { session::unlock_session(self, request).await }
    }
    fn add_session_user<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::AddSessionUserRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::AddSessionUserResponse>> + Send {
        async move { session::add_session_user(self, request).await }
    }
    fn remove_session_user<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::RemoveSessionUserRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::RemoveSessionUserResponse>> + Send {
        async move { session::remove_session_user(self, request).await }
    }
    fn list_session_users<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListSessionUsersRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListSessionUsersResponse>> + Send {
        async move { session::list_session_users(self, request).await }
    }

    // ── Addon ─────────────────────────────────────────────────────────────

    fn execute_addon_command(
        &self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ExecuteAddonCommandRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<ServiceStream<crate::zem::ExecuteAddonCommandResponse>>> + Send {
        async move {
            let response = addon::execute_addon_command(self, request).await?;
            Ok(response.map_body(|s| Box::pin(s) as ServiceStream<crate::zem::ExecuteAddonCommandResponse>))
        }
    }

    fn list_addons<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::ListAddonsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::ListAddonsResponse>> + Send {
        async move { addon::list_addons(self, request).await }
    }

    fn update_addon_status<'a>(
        &'a self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::UpdateAddonStatusRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<crate::zem::UpdateAddonStatusResponse>> + Send {
        async move { addon::update_addon_status(self, request).await }
    }

    // ── Events ────────────────────────────────────────────────────────────

    fn watch_events(
        &self,
        _ctx: RequestContext,
        request: ServiceRequest<'_, crate::zem::WatchEventsRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<ServiceStream<crate::zem::WatchEventsResponse>>> + Send {
        async move {
            let response = events::watch_events(&self.event_tx, request).await?;
            Ok(response.map_body(|s| Box::pin(s) as ServiceStream<crate::zem::WatchEventsResponse>))
        }
    }
}

// ── Server startup ──────────────────────────────────────────────────────────

pub async fn serve(
    db: Arc<Database>,
    addon_manager: Arc<AddonManager>,
    addr: &str,
    event_tx: broadcast::Sender<Event>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr: std::net::SocketAddr = addr.parse()?;
    let router = Router::new().add_service(Arc::new(ZemServiceImpl::new(db.clone(), addon_manager.clone(), event_tx)));

    let service = connectrpc::ConnectRpcService::new(router);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("ConnectRPC server listening on {}", addr);

    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;

    loop {
        tokio::select! {
            result = listener.accept() => {
                let (stream, _) = result?;
                let svc = service.clone();
                tokio::spawn(async move {
                    let io = hyper_util::rt::TokioIo::new(stream);
                    let hyper_svc = hyper_util::service::TowerToHyperService::new(svc);
                    if let Err(e) = hyper::server::conn::http1::Builder::new()
                        .serve_connection(io, hyper_svc)
                        .with_upgrades()
                        .await
                    {
                        tracing::warn!("Connection error: {}", e);
                    }
                });
            }
            _ = tokio::signal::ctrl_c() => {
                tracing::info!("Shutting down (SIGINT)...");
                break;
            }
            _ = sigterm.recv() => {
                tracing::info!("Shutting down (SIGTERM)...");
                break;
            }
        }
    }
    Ok(())
}

pub async fn serve_admin(
    db: Arc<Database>,
    socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let router = Router::new().add_service(Arc::new(admin::AdminServiceImpl::new(db)));
    let service = connectrpc::ConnectRpcService::new(router);
    let listener = tokio::net::UnixListener::bind(socket_path)?;
    tracing::info!("Admin socket listening on {}", socket_path);

    loop {
        let (stream, _) = listener.accept().await?;
        let svc = service.clone();
        tokio::spawn(async move {
            let io = hyper_util::rt::TokioIo::new(stream);
            let hyper_svc = hyper_util::service::TowerToHyperService::new(svc);
            if let Err(e) = hyper::server::conn::http2::Builder::new(hyper_util::rt::TokioExecutor::new())
                .serve_connection(io, hyper_svc)
                .await
            {
                tracing::warn!("Admin connection error: {}", e);
            }
        });
    }
}

pub async fn serve_addon_db(
    service_impl: crate::rpc::addon_db::AddonDbServiceImpl,
    socket_path: &str,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let router = Router::new().add_service(Arc::new(service_impl));
    let service = connectrpc::ConnectRpcService::new(router);
    let listener = tokio::net::UnixListener::bind(socket_path)?;
    tracing::info!("AddonDb socket listening on {}", socket_path);

    loop {
        let (stream, _) = listener.accept().await?;
        let svc = service.clone();
        tokio::spawn(async move {
            let io = hyper_util::rt::TokioIo::new(stream);
            let hyper_svc = hyper_util::service::TowerToHyperService::new(svc);
            if let Err(e) = hyper::server::conn::http2::Builder::new(hyper_util::rt::TokioExecutor::new())
                .serve_connection(io, hyper_svc)
                .await
            {
                tracing::warn!("AddonDb connection error: {}", e);
            }
        });
    }
}
