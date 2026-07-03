use tonic::Status;
use zem_common::proto::Event;

pub(super) fn internal_err(e: impl std::fmt::Display) -> Status {
    Status::internal(e.to_string())
}

pub(super) fn build_event(event_type: &str, payload: &serde_json::Value) -> Event {
    Event {
        event_type: event_type.to_string(),
        payload: payload.to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
    }
}
