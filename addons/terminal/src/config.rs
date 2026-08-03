use zem_addon_sdk::ConfigField;

/// `max_scrollback_size` — max scrollback buffer in megabytes.
pub fn max_scrollback_size() -> ConfigField {
    ConfigField::new("max_scrollback_size")
        .label("Max Scrollback Size (MB)")
        .field_type("number")
        .default("10")
        .description("Maximum scrollback buffer size in megabytes. Default is 10MB.")
}

/// `autosave_interval_seconds` — seconds between scrollback autosaves.
pub fn autosave_interval() -> ConfigField {
    ConfigField::new("autosave_interval_seconds")
        .label("Scrollback Autosave Interval (s)")
        .field_type("number")
        .default("10")
        .description("How often to save terminal scrollback to disk. Default is 10 seconds.")
}
