//! Thin bridge to the extension installer in `zem_web::ext_install`. The
//! desktop shell only supplies the directory it owns: `~/.zem/extensions`.

use crate::extensions::extensions_dir;

pub use zem_web::ext_install::InstalledExtension;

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
pub fn install_core() -> Result<InstalledExtension, String> {
    zem_web::ext_install::install_core(&extensions_dir())
}

/// Download and write an extension release (`owner/repo`, optional tag) into
/// `~/.zem/extensions/<id>`, where `<id>` comes from the release's
/// `extension-manifest.toml`.
pub fn install_source(source: &str, tag: Option<&str>) -> Result<InstalledExtension, String> {
    zem_web::ext_install::install(&extensions_dir(), source, tag)
}

/// Remove an installed extension directory. The core extension is protected.
pub fn uninstall(extension_id: &str) -> Result<(), String> {
    zem_web::ext_install::uninstall(&extensions_dir(), extension_id)
}
