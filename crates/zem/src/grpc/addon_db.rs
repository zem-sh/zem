use std::sync::Arc;

use tonic::{Request, Response, Status};
use sqlx::Row;

use crate::proto::Event as ProtoEvent;
use crate::proto_addon_db::{
    addon_db_server::{AddonDb, AddonDbServer},
    AppendDataRequest, DataRow, GetDataRequest, NotifyRequest, PaneExtraResponse,
    GetPaneExtraRequest, SetPaneCwdRequest, SetPaneExtraRequest, SetStatusRequest,
};

use crate::db::Database;

pub struct AddonDbServiceImpl {
    db: Arc<tokio::sync::Mutex<Database>>,
    event_tx: tokio::sync::broadcast::Sender<ProtoEvent>,
}

impl AddonDbServiceImpl {
    pub fn new(db: Arc<tokio::sync::Mutex<Database>>, event_tx: tokio::sync::broadcast::Sender<ProtoEvent>) -> Self {
        Self { db, event_tx }
    }

    pub fn into_service(self) -> AddonDbServer<Self> {
        AddonDbServer::new(self)
    }

    fn broadcast_event(&self, event_type: &str, pane_id: i32, payload: serde_json::Value) {
        let mut obj = payload;
        if let Some(map) = obj.as_object_mut() {
            map.insert("pane_id".to_string(), serde_json::json!(pane_id));
        }
        let _ = self.event_tx.send(super::helpers::build_event(event_type, &obj));
    }
}

#[tonic::async_trait]
impl AddonDb for AddonDbServiceImpl {
    async fn get_pane_extra(
        &self,
        request: Request<GetPaneExtraRequest>,
    ) -> Result<Response<PaneExtraResponse>, Status> {
        let pane_id = request.into_inner().pane_id;

        let db = self.db.lock().await;
        let pane = db
            .get_pane(pane_id)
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
        let pane_id = req.pane_id;

        let db = self.db.lock().await;
        let mut pane = db
            .get_pane(req.pane_id)
            .await
            .map_err(|e| Status::internal(e.to_string()))?
            .ok_or_else(|| Status::not_found("pane not found"))?;

        let new_extra = serde_json::from_str(&req.extra).unwrap_or(serde_json::Value::Null);
        if pane.extra == new_extra {
            return Ok(Response::new(()));
        }

        pane.extra = new_extra;
        db.upsert_pane(&pane)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        drop(db);
        self.broadcast_event("pane_updated", pane_id, serde_json::json!({
            "pane_id": pane_id,
            "extra": req.extra,
        }));

        Ok(Response::new(()))
    }

    async fn set_pane_cwd(
        &self,
        request: Request<SetPaneCwdRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let pane_id = req.pane_id;

        let db = self.db.lock().await;
        db.set_pane_cwd(req.pane_id, &req.cwd)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        drop(db);
        self.broadcast_event("pane_updated", pane_id, serde_json::json!({
            "pane_id": pane_id,
            "cwd": req.cwd,
        }));

        Ok(Response::new(()))
    }

    async fn set_pane_status(
        &self,
        request: Request<SetStatusRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        let pane_id = req.pane_id;
        let status = req.status.clone();

        let db = self.db.lock().await;
        let current_status = db
            .get_pane(req.pane_id)
            .await
            .map_err(|e| Status::internal(e.to_string()))?
            .map(|p| p.status.to_string());

        if current_status.as_deref() == Some(&status) {
            return Ok(Response::new(()));
        }

        db.set_pane_status(req.pane_id, &req.status)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        drop(db);
        self.broadcast_event("pane_updated", pane_id, serde_json::json!({
            "pane_id": pane_id,
            "status": status,
        }));

        Ok(Response::new(()))
    }

    async fn append_data(
        &self,
        request: Request<AppendDataRequest>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();

        let db = self.db.lock().await;
        db.append_addon_data(&req.addon_id, req.pane_id, &req.kind, &req.data)
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }

    type GetDataStream = std::pin::Pin<
        Box<dyn tokio_stream::Stream<Item = Result<DataRow, Status>> + Send>,
    >;

    async fn get_data(
        &self,
        request: Request<GetDataRequest>,
    ) -> Result<Response<Self::GetDataStream>, Status> {
        let req = request.into_inner();

        let db = self.db.lock().await;
        let pool = db.pool().clone();

        let mut rows = if req.limit > 0 {
            sqlx::query(
                "SELECT addon_id, pane_id, kind, seq, data, created_at FROM addon_data WHERE addon_id = ?1 AND kind = ?2 AND seq >= ?3 ORDER BY seq LIMIT ?4",
            )
            .bind(&req.addon_id)
            .bind(&req.kind)
            .bind(req.from_seq)
            .bind(req.limit)
            .fetch(&pool)
        } else {
            sqlx::query(
                "SELECT addon_id, pane_id, kind, seq, data, created_at FROM addon_data WHERE addon_id = ?1 AND kind = ?2 AND seq >= ?3 ORDER BY seq",
            )
            .bind(&req.addon_id)
            .bind(&req.kind)
            .bind(req.from_seq)
            .fetch(&pool)
        };

        let (tx, rx) = tokio::sync::mpsc::channel(64);

        tokio::spawn(async move {
            use futures_util::StreamExt;
            while let Some(result) = rows.next().await {
                let row = match result {
                    Ok(row) => row,
                    Err(e) => {
                        let _ = tx.send(Err(Status::internal(e.to_string()))).await;
                        break;
                    }
                };

                let addon_id: String = row.try_get("addon_id").unwrap_or_default();
                let pane_id: Option<i32> = row.try_get("pane_id").ok().flatten();
                let kind: String = row.try_get("kind").unwrap_or_default();
                let seq: i32 = row.try_get("seq").unwrap_or(0);
                let data: Vec<u8> = row.try_get("data").unwrap_or_default();
                let created_at: String = row.try_get("created_at").unwrap_or_default();

                let _ = tx.send(Ok(DataRow {
                    addon_id,
                    pane_id,
                    kind,
                    seq,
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

        let db = self.db.lock().await;
        db.push_notification(&req.title, &req.body, &req.level, "addon", "pane", Some(req.pane_id))
            .await
            .map_err(|e| Status::internal(e.to_string()))?;

        Ok(Response::new(()))
    }
}
