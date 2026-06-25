// Pane kinds
pub const PANE_KIND_TERMINAL: &str = "terminal";

// Pane status
pub const PANE_STATUS_RUNNING: &str = "running";
pub const PANE_STATUS_ERROR: &str = "error";
pub const PANE_STATUS_EXITED: &str = "exited";

// Stream message kinds
pub const STREAM_KIND_INIT: &str = "init";
pub const STREAM_KIND_INPUT: &str = "input";
pub const STREAM_KIND_RESIZE: &str = "resize";
pub const STREAM_KIND_FOCUS: &str = "focus";

// PaneOutput kinds
pub const OUTPUT_KIND_DATA: &str = "output";
pub const OUTPUT_KIND_EXIT: &str = "exit";

// Default names
pub const DEFAULT_ENVIRONMENT_NAME: &str = "development";
pub const DEFAULT_TAB_NAME: &str = "Terminal";

// Shell
pub const SHELL: &str = "sh";
pub const SHELL_ARG: &str = "-c";
