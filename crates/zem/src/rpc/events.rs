use std::pin::Pin;

use futures_util::Stream;
use tokio::sync::{broadcast, mpsc};
use crate::zem::{WatchEventsRequest, WatchEventsResponse};

use connectrpc::error::ConnectError;
use connectrpc::response::Response;

pub(super) type WatchEventsStream =
    Pin<Box<dyn Stream<Item = Result<WatchEventsResponse, ConnectError>> + Send>>;

pub(super) async fn watch_events(
    event_tx: &broadcast::Sender<crate::zem::Event>,
    _request: connectrpc::ServiceRequest<'_, WatchEventsRequest>,
) -> Result<Response<WatchEventsStream>, ConnectError> {
    let mut rx = event_tx.subscribe();
    let (tx, output_rx) = mpsc::channel(64);

    tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(event) => {
                    let resp = WatchEventsResponse {
                        event: Some(event).into(),
                        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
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
    Response::ok(Box::pin(stream))
}
