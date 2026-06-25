use std::sync::Arc;

use tonic::{Request, Response, Status};

use maal_common::proto_addon_db::{
    addon_db_server::{AddonDb, AddonDbServer},
    AppendDataRequest, GetDataRequest, NotifyRequest, PaneDataRow, PaneExtraResponse,
    SetPaneCwdRequest, SetPaneExtraRequest, SetStatusRequest, TokenRequest,
};

use crate::addon_manager::token::TokenManager;
use crate::db::Database;

pub struct AddonDbServiceImpl {
    db: Arc<tokio::sync::Mutex<Database>>,
    token_manager: TokenManager,
}

impl AddonDbServiceImpl {
    pub fn new(db: Arc<tokio::sync::Mutex<Database>>, secret: &[u8]) -> Self {
        Self {
            db,
            token_manager: TokenManager::new(secret),
        }
    }

    pub fn into_service(self) -> AddonDbServer<Self> {
        AddonDbServer::new(self)
    }

    fn validate_token(&self, token_str: &str) -> Result<crate::addon_manager::token::DbToken, Status> {
        self.token_manager
            .validate(token_str)
            .map_err(|e| Status::permission_denied(e))
    }
}

#[tonic::async_trait]
impl AddonDb for AddonDbServiceImpl {
    async fn get_pane_extra(
        &self,
        request: Request<TokenRequest>,
    ) -> Result<Response<PaneExtraResponse>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_read_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "panes").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        let pane = db
            .get_pane(token.pane_id)
            .await
            .map_err(|e| Status::internal(e.to_string()))?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        Ok(Response::new(PaneExtraResponse {
            extra: pane.extra.to_string(),
        }))
    }

    async fn set_pane_extra(
        &self,
        request: Request<SetPaneExtraRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_write_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "panes").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        let mut pane = db
            .get_pane(token.pane_id)
            .await
            .map_err(|e| Status::internal(e.to_string()))?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        pane.extra = serde_json::from_str(&req.extra).unwrap_or(serde_json::Value::Null);
        db.upsert_pane(&pane)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }

    async fn set_pane_cwd(
        &self,
        request: Request<SetPaneCwdRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_write_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "panes").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        db.set_pane_cwd(token.pane_id, &req.cwd)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }

    async fn set_pane_status(
        &self,
        request: Request<SetStatusRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_write_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "panes").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        db.set_pane_status(token.pane_id, &req.status)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }

    async fn append_pane_data(
        &self,
        request: Request<AppendDataRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_write_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "pane_data").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        db.append_pane_data(token.pane_id, &req.kind, &req.data)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }

    type GetPaneDataStream = std::pin::Pin<
        Box<dyn tokio_stream::Stream<Item = Result<PaneDataRow, Status>> + Send>,
    >;

    async fn get_pane_data(
        &self,
        request: Request<GetDataRequest>,
    ) -> Result<Response<Self::GetPaneDataStream>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_read_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "pane_data").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        let conn = db.connect().map_err(|e| Status::internal(e.to_string()))?;

        let mut rows = if req.limit > 0 {
            conn.query(
                "SELECT seq, kind, data, created_at FROM pane_data WHERE pane_id = ?1 AND kind = ?2 AND seq >= ?3 ORDER BY seq LIMIT ?4",
                (token.pane_id, req.kind, req.from_seq, req.limit),
            )
            .await
            .map_err(|e| Status::internal(e.to_string()))?
        } else {
            conn.query(
                "SELECT seq, kind, data, created_at FROM pane_data WHERE pane_id = ?1 AND kind = ?2 AND seq >= ?3 ORDER BY seq",
                (token.pane_id, req.kind, req.from_seq),
            )
            .await
            .map_err(|e| Status::internal(e.to_string()))?
        };

        let (tx, rx) = tokio::sync::mpsc::channel(64);

        tokio::spawn(async move {
            while let Ok(Some(row)) = rows.next().await {
                let seq = row.get_value(0).ok().and_then(|v| v.as_integer().copied()).unwrap_or(0) as i32;
                let kind = row.get_value(1).ok().and_then(|v| v.as_text().cloned()).unwrap_or_default();
                let data = row.get_value(2).ok().and_then(|v| v.as_blob().cloned()).unwrap_or_default();
                let created_at = row.get_value(3).ok().and_then(|v| v.as_text().cloned()).unwrap_or_default();

                let _ = tx.send(Ok(PaneDataRow {
                    seq,
                    kind,
                    data,
                    created_at,
                })).await;
            }
        });

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }

    async fn notify(
        &self,
        request: Request<NotifyRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let token = self.validate_token(&req.token)?;

        self.token_manager.check_write_access(&token).map_err(|e| Status::permission_denied(e))?;
        self.token_manager.check_table_access(&token, "notifications").map_err(|e| Status::permission_denied(e))?;

        let db = self.db.lock().await;
        db.push_notification(&req.title, &req.body, &req.level, "addon", "pane", Some(token.pane_id))
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }
}
