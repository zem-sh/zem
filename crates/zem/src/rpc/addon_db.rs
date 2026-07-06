use std::pin::Pin;
use std::sync::Arc;

use connectrpc::error::{ConnectError, ErrorCode};
use connectrpc::response::Response;
use sqlx::Row;

use crate::zem::Event as ProtoEvent;
use crate::app::{
    AddonDb, DataRow, GetDataRequest, NotifyRequest, PaneExtraResponse,
    GetPaneExtraRequest, SetPaneCwdRequest, SetPaneExtraRequest, SetStatusRequest,
};

use crate::db::Database;

pub struct AddonDbServiceImpl {
    db: Arc<Database>,
    event_tx: tokio::sync::broadcast::Sender<ProtoEvent>,
}

impl AddonDbServiceImpl {
    pub fn new(db: Arc<Database>, event_tx: tokio::sync::broadcast::Sender<ProtoEvent>) -> Self {
        Self { db, event_tx }
    }

    fn broadcast_event(&self, event_type: &str, pane_id: i32, payload: serde_json::Value) {
        let mut obj = payload;
        if let Some(map) = obj.as_object_mut() {
            map.insert("pane_id".to_string(), serde_json::json!(pane_id));
        }
        let _ = self.event_tx.send(super::helpers::build_event(event_type, &obj));
    }
}

impl AddonDb for AddonDbServiceImpl {
    fn get_pane_extra<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, GetPaneExtraRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<PaneExtraResponse>> + Send {
        async move {
            let pane_id = request.view().pane_id;
            let db = self.db.clone();
            let pane = db
                .get_pane(pane_id)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?
                .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "pane not found".to_string()))?;
            Response::ok(PaneExtraResponse {
                extra: pane.extra.to_string(),
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn set_pane_extra<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, SetPaneExtraRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<buffa_types::google::protobuf::Empty>> + Send {
        async move {
            let req = request.view();
            let pane_id = req.pane_id;
            let db = self.db.clone();
            let mut pane = db
                .get_pane(req.pane_id)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?
                .ok_or_else(|| ConnectError::new(ErrorCode::NotFound, "pane not found".to_string()))?;

            let new_extra = serde_json::from_str(&req.extra).unwrap_or(serde_json::Value::Null);
            if pane.extra == new_extra {
                return Response::ok(buffa_types::google::protobuf::Empty {
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                });
            }

            pane.extra = new_extra;
            db.upsert_pane(&pane)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

            drop(db);
            self.broadcast_event("pane_updated", pane_id, serde_json::json!({
                "pane_id": pane_id,
                "extra": req.extra,
            }));

            Response::ok(buffa_types::google::protobuf::Empty {
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn set_pane_cwd<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, SetPaneCwdRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<buffa_types::google::protobuf::Empty>> + Send {
        async move {
            let req = request.view();
            let pane_id = req.pane_id;
            let db = self.db.clone();
            db.set_pane_cwd(req.pane_id, &req.cwd)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

            drop(db);
            self.broadcast_event("pane_updated", pane_id, serde_json::json!({
                "pane_id": pane_id,
                "cwd": req.cwd,
            }));

            Response::ok(buffa_types::google::protobuf::Empty {
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn set_pane_status<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, SetStatusRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<buffa_types::google::protobuf::Empty>> + Send {
        async move {
            let req = request.view();
            let pane_id = req.pane_id;
            let status = req.status.to_string();

            let db = self.db.clone();
            let current_status = db
                .get_pane(req.pane_id)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?
                .map(|p| p.status.to_string());

            if current_status.as_deref() == Some(&status) {
                return Response::ok(buffa_types::google::protobuf::Empty {
                    __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                });
            }

            db.set_pane_status(req.pane_id, &req.status)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

            drop(db);
            self.broadcast_event("pane_updated", pane_id, serde_json::json!({
                "pane_id": pane_id,
                "status": status,
            }));

            Response::ok(buffa_types::google::protobuf::Empty {
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn append_data<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, crate::app::AppendDataRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<buffa_types::google::protobuf::Empty>> + Send {
        async move {
            let req = request.view();
            let db = self.db.clone();
            db.append_addon_data(&req.addon_id, req.pane_id, &req.key, &req.data)
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

            Response::ok(buffa_types::google::protobuf::Empty {
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }

    fn get_data<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, GetDataRequest>,
    ) -> Pin<Box<dyn std::future::Future<Output = connectrpc::ServiceResult<connectrpc::ServiceStream<DataRow>>> + Send + 'a>> {
        let req = request.view();
        let addon_id = req.addon_id.to_string();
        let key = req.key.to_string();
        let from_seq = req.from_seq;
        let limit = req.limit;
        let db = self.db.clone();
        Box::pin(async move {
            let db = db.clone();
            let pool = db.pool().clone();

            let mut rows = if limit > 0 {
                sqlx::query(
                    "SELECT addon_id, pane_id, key, seq, data, created_at FROM addon_data WHERE addon_id = ?1 AND key = ?2 AND seq >= ?3 ORDER BY seq LIMIT ?4",
                )
                .bind(&addon_id)
                .bind(&key)
                .bind(from_seq)
                .bind(limit)
                .fetch(&pool)
            } else {
                sqlx::query(
                    "SELECT addon_id, pane_id, key, seq, data, created_at FROM addon_data WHERE addon_id = ?1 AND key = ?2 AND seq >= ?3 ORDER BY seq",
                )
                .bind(&addon_id)
                .bind(&key)
                .bind(from_seq)
                .fetch(&pool)
            };

            let (tx, rx) = tokio::sync::mpsc::channel(64);

            tokio::spawn(async move {
                use futures_util::StreamExt;
                while let Some(result) = rows.next().await {
                    let row = match result {
                        Ok(row) => row,
                        Err(e) => {
                            let _ = tx.send(Err(ConnectError::new(ErrorCode::Internal, e.to_string()))).await;
                            break;
                        }
                    };

                    let addon_id: String = row.try_get("addon_id").unwrap_or_default();
                    let pane_id: Option<i32> = row.try_get("pane_id").ok().flatten();
                    let key: String = row.try_get("key").unwrap_or_default();
                    let seq: i32 = row.try_get("seq").unwrap_or(0);
                    let data: Vec<u8> = row.try_get("data").unwrap_or_default();
                    let created_at: String = row.try_get("created_at").unwrap_or_default();

                    let _ = tx.send(Ok(DataRow {
                        addon_id,
                        pane_id,
                        key,
                        seq,
                        data,
                        created_at,
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
                    })).await;
                }
            });

            let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
            Response::ok(Box::pin(stream) as connectrpc::ServiceStream<DataRow>)
        })
    }

    fn notify<'a>(
        &'a self,
        _ctx: connectrpc::RequestContext,
        request: connectrpc::ServiceRequest<'_, NotifyRequest>,
    ) -> impl std::future::Future<Output = connectrpc::ServiceResult<buffa_types::google::protobuf::Empty>> + Send {
        async move {
            let req = request.view();
            let db = self.db.clone();
            db.push_notification(&req.title, &req.body, &req.level, "addon", "pane", Some(req.pane_id))
                .await
                .map_err(|e| ConnectError::new(ErrorCode::Internal, e.to_string()))?;

            Response::ok(buffa_types::google::protobuf::Empty {
                __buffa_unknown_fields: ::buffa::UnknownFields::default(),
            })
        }
    }
}
