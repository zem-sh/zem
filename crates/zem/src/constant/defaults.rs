// Network defaults
pub const DEFAULT_HOST: &str = "127.0.0.1";
pub const DEFAULT_PORT: u16 = 50051;

// Channel buffer sizes
pub const NOTIFICATION_CHANNEL_BUFFER: usize = 64;

// Timeout durations (milliseconds)
pub const STOP_POLL_INTERVAL_MS: u64 = 100;
pub const STOP_MAX_ATTEMPTS: u32 = 50;
pub const SIGKILL_DELAY_MS: u64 = 500;
