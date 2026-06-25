// Terminal defaults
pub const DEFAULT_COLS: u16 = 80;
pub const DEFAULT_ROWS: u16 = 24;
pub const DEFAULT_WIDTH_PX: u16 = 640;
pub const DEFAULT_HEIGHT_PX: u16 = 384;

// Network defaults
pub const DEFAULT_HOST: &str = "127.0.0.1";
pub const DEFAULT_PORT: u16 = 50051;

// Channel buffer sizes
pub const NOTIFICATION_CHANNEL_BUFFER: usize = 64;
pub const PTY_OUTPUT_CHANNEL_BUFFER: usize = 64;

// Timeout durations (milliseconds)
pub const SHUTDOWN_GRACE_PERIOD_MS: u64 = 200;
pub const STOP_POLL_INTERVAL_MS: u64 = 100;
pub const STOP_MAX_ATTEMPTS: u32 = 50;
pub const SIGKILL_DELAY_MS: u64 = 500;
pub const BROADCAST_READ_RETRY_MS: u64 = 10;

// Session
pub const DEFAULT_SESSION_ID: i32 = 1;
