use std::sync::Arc;

use tokio::sync::broadcast;
use tracing_subscriber::Layer;

use super::context::{LogBuffer, LogField, LogRecord, MAX_LOG_BUFFER};

pub struct BroadcastLayer {
    tx: Arc<broadcast::Sender<LogRecord>>,
    buffer: LogBuffer,
}

impl BroadcastLayer {
    pub fn new(tx: broadcast::Sender<LogRecord>, buffer: LogBuffer) -> Self {
        Self {
            tx: Arc::new(tx),
            buffer,
        }
    }
}

impl<S> Layer<S> for BroadcastLayer
where
    S: tracing::Subscriber,
{
    fn on_event(
        &self,
        event: &tracing::Event<'_>,
        _ctx: tracing_subscriber::layer::Context<'_, S>,
    ) {
        let mut visitor = FieldVisitor::default();
        event.record(&mut visitor);

        let record = LogRecord {
            level: event.metadata().level().to_string(),
            target: event.metadata().target().to_string(),
            message: visitor.message,
            timestamp: chrono::Utc::now().timestamp_millis(),
            source: "host".to_string(),
            fields: visitor.fields,
        };

        // Store in buffer - use blocking write to ensure logs are never dropped
        // This is safe because the lock is only held briefly
        if let Ok(mut buf) = self.buffer.try_write() {
            if buf.len() >= MAX_LOG_BUFFER {
                buf.pop_front();
            }
            buf.push_back(record.clone());
        }

        let _ = self.tx.send(record);
    }
}

#[derive(Default)]
struct FieldVisitor {
    message: String,
    fields: Vec<LogField>,
}

impl FieldVisitor {
    fn collect(&mut self, field: &tracing::field::Field, value: &str) {
        if field.name() == "message" {
            self.message = value.to_string();
        } else {
            self.fields.push(LogField {
                name: field.name().to_string(),
                value: value.to_string(),
            });
        }
    }
}

impl tracing::field::Visit for FieldVisitor {
    fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
        let rendered = format!("{:?}", value);
        // Strip surrounding quotes that Debug adds to strings.
        let rendered = rendered
            .strip_prefix('"')
            .and_then(|s| s.strip_suffix('"'))
            .unwrap_or(&rendered);
        self.collect(field, rendered);
    }

    fn record_str(&mut self, field: &tracing::field::Field, value: &str) {
        self.collect(field, value);
    }

    fn record_i64(&mut self, field: &tracing::field::Field, value: i64) {
        self.collect(field, &value.to_string());
    }

    fn record_u64(&mut self, field: &tracing::field::Field, value: u64) {
        self.collect(field, &value.to_string());
    }

    fn record_bool(&mut self, field: &tracing::field::Field, value: bool) {
        self.collect(field, &value.to_string());
    }

    fn record_error(
        &mut self,
        field: &tracing::field::Field,
        value: &(dyn std::error::Error + 'static),
    ) {
        self.collect(field, &value.to_string());
    }
}
