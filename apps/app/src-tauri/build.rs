fn main() {
    // tauri-build reads the bundle icon out of `icons/` and embeds it into the
    // binary (that is what macOS shows in the Dock in dev). Without this, cargo
    // has no reason to re-run the build script when only the icon changes, and
    // the app keeps showing the icon it was compiled with.
    println!("cargo:rerun-if-changed=icons");

    // The window is served by the in-process host, so its origin is not a local
    // Tauri URL — and Tauri only lets a non-local origin call the app's own
    // commands when an ACL entry allows it. Declaring them here generates the
    // `allow-<command>` permissions that `capabilities/default.json` grants.
    //
    // Keep this list in step with `generate_handler!` in `src/lib.rs`: a command
    // that is registered but not declared is refused on every origin.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "desktop_settings",
            "set_autostart",
            "set_tray_visible",
            "set_traffic_lights_visible",
            "set_transparent_background",
            "open_server_log",
            "open_server_dir",
            "browser_open_external",
            "browser_open_native",
            "browser_move_native",
            "browser_close_native",
            "home_dir",
            "read_text_file",
            "list_directory",
            "open_path",
            "copy_to_clipboard",
            "set_clipboard_text",
            "save_file",
            "cut_to_clipboard",
            "paste_clipboard",
            "delete_entry",
            "rename_entry",
            "create_entry",
            "copy_files_to_directory",
            "capture_drag",
        ]),
    ))
    .expect("failed to run tauri-build");
}
