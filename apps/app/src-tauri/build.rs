fn main() {
    // tauri-build reads the bundle icon out of `icons/` and embeds it into the
    // binary (that is what macOS shows in the Dock in dev). Without this, cargo
    // has no reason to re-run the build script when only the icon changes, and
    // the app keeps showing the icon it was compiled with.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
