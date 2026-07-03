use std::pin::Pin;

use futures_util::Stream;
use tokio::sync::{broadcast, mpsc};
use zem_common::proto::{WatchEventsRequest, WatchEventsResponse};

use tonic::{Response, Status};

pub(super) type WatchEventsStream =
    Pin<Box<dyn Stream<Item = Result<WatchEventsResponse, Status>> + Send>>;

pub(super) async fn watch_events(
    event_tx: &broadcast::Sender<zem_common::proto::Event>,
    _request: tonic::Request<WatchEventsRequest>,
) -> Result<Response<WatchEventsStream>, Status> {
    let mut rx = event_tx.subscribe();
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
