//! The core pane extension, installed through the shared installer in
//! `zem_web::ext_install`. The desktop shell only supplies the directory it
//! owns: `~/.zem/extensions`.
//!
//! Installing and removing extensions from the UI is the host's job — the
//! window asks `/host/extensions/*`. What stays here is the one thing a shell
//! can do that a page cannot: make sure the bundle is on disk before the first
//! window is drawn.

/// Install (or update) the core pane extension in the background. Called
/// during app setup.
pub fn ensure_core_extension_installed() {
    std::thread::spawn(|| {
        if let Err(error) = install_core() {
            eprintln!("zem: core extension install failed: {error}");
        }
    });
}

/// Download and write the newest core extension release compatible with this
/// app's major version.
fn install_core() -> Result<zem_web::ext_install::InstalledExtension, String> {
    let extensions = zem_web::connections::data_dir().join("extensions");
    zem_web::ext_install::install_core(&extensions)
}
