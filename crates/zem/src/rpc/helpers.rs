use connectrpc::error::{ConnectError, ErrorCode};
use crate::zem::Event;

pub(super) fn internal_err(e: impl std::fmt::Display) -> ConnectError {
    ConnectError::new(ErrorCode::Internal, e.to_string())
}

pub(super) fn build_event(event_type: &str, payload: &serde_json::Value) -> Event {
    Event {
        event_type: event_type.to_string(),
        payload: payload.to_string(),
        timestamp: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
        __buffa_unknown_fields: ::buffa::UnknownFields::default(),
    }
}
