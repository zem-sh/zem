use std::sync::Arc;

use connectrpc::response::Response;

use crate::zem::admin::AdminService;
use crate::zem::admin::{
    AddUserRequest, AddUserResponse, ListUsersRequest, ListUsersResponse, RemoveUserRequest,
    RemoveUserResponse, UserInfo,
};

use super::helpers::internal_err;
use crate::db::Database;

pub struct AdminServiceImpl {
    db: Arc<Database>,
}

impl AdminServiceImpl {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl AdminService for AdminServiceImpl {
    fn add_user<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, AddUserRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<AddUserResponse>> + Send {
        async move {
            let req = request.view();
            let db = self.db.clone();
            let user = db.add_user(&req.username).await.map_err(internal_err)?;
            Response::ok(AddUserResponse {
                uuid: user.uuid,
                username: user.username,
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn remove_user<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, RemoveUserRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<RemoveUserResponse>> + Send {
        async move {
            let req = request.view();
            let db = self.db.clone();
            let user = if req.identifier.parse::<uuid::Uuid>().is_ok() {
                db.remove_user(&req.identifier)
                    .await
                    .map_err(internal_err)?
            } else {
                db.remove_user_by_username(&req.identifier)
                    .await
                    .map_err(internal_err)?
            };
            Response::ok(RemoveUserResponse {
                uuid: user.uuid,
                username: user.username,
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn list_users<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        _request: connectrpc::ServiceRequest<'_, ListUsersRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<ListUsersResponse>> + Send {
        async move {
            let db = self.db.clone();
            let users = db.list_users().await.map_err(internal_err)?;
            let items = users
                .into_iter()
                .map(|u| UserInfo {
                    uuid: u.uuid,
                    username: u.username,
                    active_session_id: u.active_session_id,
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                })
                .collect();
            Response::ok(ListUsersResponse { users: items, __buffa_unknown_fields: ::buffa::UnknownFields::default() })
        }
    }
}
