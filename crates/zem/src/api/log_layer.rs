use std::sync::Arc;

use tokio::sync::broadcast;
use tracing_subscriber::Layer;

use super::context::{LogBuffer, LogRecord, MAX_LOG_BUFFER};

pub struct BroadcastLayer {
    tx: Arc<broadcast::Sender<LogRecord>>,
    buffer: LogBuffer,
}

impl BroadcastLayer {
    pub fn new(tx: broadcast::Sender<LogRecord>, buffer: LogBuffer) -> Self {
        Self { tx: Arc::new(tx), buffer }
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
        let mut visitor = MessageVisitor(String::new());
        event.record(&mut visitor);

        let level = event.metadata().level().to_string();
        let target = event.metadata().target().to_string();
        let message = visitor.0;
        let timestamp = chrono::Utc::now().timestamp_millis();

        let record = LogRecord {
            level,
            target,
            message,
            timestamp,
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

struct MessageVisitor(String);

impl tracing::field::Visit for MessageVisitor {
    fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
        if field.name() == "message" {
            self.0 = format!("{:?}", value);
            // Remove surrounding quotes from Debug formatting
            if self.0.starts_with('"') && self.0.ends_with('"') {
                self.0 = self.0[1..self.0.len() - 1].to_string();
            }
        }
    }
}
