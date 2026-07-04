use std::sync::Arc;

use tokio::sync::Mutex;
use tonic::{Request, Response, Status};

use crate::proto::admin::admin_service_server::{AdminService, AdminServiceServer};
use crate::proto::admin::{
    AddUserRequest, AddUserResponse, ListUsersRequest, ListUsersResponse, RemoveUserRequest,
    RemoveUserResponse, UserInfo,
};

use super::helpers::internal_err;
use crate::db::Database;

pub struct AdminServiceImpl {
    db: Arc<Mutex<Database>>,
}

impl AdminServiceImpl {
    pub fn new(db: Arc<Mutex<Database>>) -> Self {
        Self { db }
    }

    pub fn into_server(self) -> AdminServiceServer<Self> {
        AdminServiceServer::new(self)
    }
}

#[tonic::async_trait]
impl AdminService for AdminServiceImpl {
    async fn add_user(
        &self,
        request: Request<AddUserRequest>,
    ) -> Result<Response<AddUserResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let user = db.add_user(&req.username).await.map_err(internal_err)?;
        Ok(Response::new(AddUserResponse {
            uuid: user.uuid,
            username: user.username,
        }))
    }

    async fn remove_user(
        &self,
        request: Request<RemoveUserRequest>,
    ) -> Result<Response<RemoveUserResponse>, Status> {
        let req = request.into_inner();
        let db = self.db.lock().await;
        let user = if req.identifier.parse::<uuid::Uuid>().is_ok() {
            db.remove_user(&req.identifier)
                .await
                .map_err(internal_err)?
        } else {
            db.remove_user_by_username(&req.identifier)
                .await
                .map_err(internal_err)?
        };
        Ok(Response::new(RemoveUserResponse {
            uuid: user.uuid,
            username: user.username,
        }))
    }

    async fn list_users(
        &self,
        _request: Request<ListUsersRequest>,
    ) -> Result<Response<ListUsersResponse>, Status> {
        let db = self.db.lock().await;
        let users = db.list_users().await.map_err(internal_err)?;
        let items = users
            .into_iter()
            .map(|u| UserInfo {
                uuid: u.uuid,
                username: u.username,
                focused_workspace_id: u.focused_workspace_id,
                focused_tab_id: u.focused_tab_id,
                focused_pane_id: u.focused_pane_id,
            })
            .collect();
        Ok(Response::new(ListUsersResponse { users: items }))
    }
}
