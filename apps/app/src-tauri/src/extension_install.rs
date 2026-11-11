//! Install the core pane extension into `~/.zem/extensions` from GitHub.
//!
//! The zem server handles addons only; the desktop shell is the host that owns
//! the web client's pane extensions. On startup (and on demand) we make sure the
//! `sh.zem.base` extension is present in `~/.zem/extensions/sh.zem.base` so the
//! gateway in [`crate::extensions`] can serve a complete bundle.
//!
//! A release publishes the bundle (`index.js`), its pane manifest, the
//! bundle's font files and the standalone terminal WASM core. GitHub release
//! asset names cannot contain `/`, so the build flattens `dist/assets/*` to
//! their base names; we rewrite them back under `assets/` to match the
//! bundle's `new URL("assets/<name>", import.meta.url)` references.
//!
//! Everything here is best-effort: a failure is logged and the app still starts
//! (an offline shell keeps whatever is already installed).

use std::path::{Path, PathBuf};
use std::time::Duration;

use semver::Version;
use serde::{Deserialize, Serialize};

use crate::extensions::extensions_dir;

/// Core extension id — also its directory name under `~/.zem/extensions`.
const CORE_EXTENSION_ID: &str = "sh.zem.base";
/// GitHub repository that publishes the core addon + extension release.
const CORE_REPOSITORY: &str = "zem-sh/base";
/// GitHub requires a `User-Agent` on every API request.
const USER_AGENT: &str = "zem-desktop";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

/// What the installer records so it can skip re-downloading an installed version.
#[derive(Deserialize, Serialize)]
struct Metadata {
    version: String,
    source: String,
}

/// Install the core extension in the background. Called during app setup.
pub fn ensure_core_extension_installed() {
    std::thread::spawn(|| {
        if let Err(error) = install() {
            eprintln!("zem: core extension install failed: {error}");
        }
    });
}

/// Download and write the newest compatible core extension release.
///
/// Downloads everything into memory first, so a partial network failure never
/// leaves a half-written extension behind.
pub fn install() -> Result<(), String> {
    let directory = extensions_dir().join(CORE_EXTENSION_ID);
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| error.to_string())?;

    let url = format!("https://api.github.com/repos/{CORE_REPOSITORY}/releases?per_page=100");
    let releases: Vec<Release> = client
        .get(url)
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .map_err(|error| format!("failed to list releases: {error}"))?
        .json()
        .map_err(|error| format!("failed to parse releases: {error}"))?;

    let release = select_release(&releases, zem_major()).ok_or("no compatible base release found")?;

    // Skip when the same release is already installed.
    if read_installed_version(&directory).as_deref() == Some(release.tag_name.as_str())
        && directory.join("index.js").exists()
    {
        return Ok(());
    }

    let mut files: Vec<(PathBuf, Vec<u8>)> = Vec::new();
    for asset in &release.assets {
        let Some(relative) = extension_path(&asset.name) else {
            continue; // addon binaries / addon manifest belong to the server
        };
        let bytes = client
            .get(&asset.browser_download_url)
            .send()
            .and_then(reqwest::blocking::Response::error_for_status)
            .map_err(|error| format!("failed to download {}: {error}", asset.name))?
            .bytes()
            .map_err(|error| format!("failed to read {}: {error}", asset.name))?
            .to_vec();
        files.push((relative, bytes));
    }

    if !files.iter().any(|(path, _)| path == Path::new("index.js")) {
        return Err(format!(
            "release {} has no index.js extension bundle",
            release.tag_name
        ));
    }

    for (relative, bytes) in &files {
        let path = directory.join(relative);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
    }
    write_metadata(&directory, &release.tag_name)?;

    eprintln!(
        "zem: installed core extension {CORE_EXTENSION_ID}@{} ({} files)",
        release.tag_name,
        files.len()
    );
    Ok(())
}

/// Map a release asset name to its path inside the extension directory.
fn extension_path(name: &str) -> Option<PathBuf> {
    match name {
        "index.js" => Some(PathBuf::from("index.js")),
        "pane-manifest.toml" => Some(PathBuf::from("pane-manifest.toml")),
        // The terminal core is a standalone asset (`new URL("assets/terminal.wasm")`
        // from the bundle), not embedded in index.js.
        "terminal.wasm" => Some(Path::new("assets").join(name)),
        _ if is_font(name) => Some(Path::new("assets").join(name)),
        _ => None,
    }
}

fn is_font(name: &str) -> bool {
    [".ttf", ".otf", ".woff", ".woff2"]
        .iter()
        .any(|extension| name.ends_with(extension))
}

/// zem's major version, used to prefer a matching base release.
fn zem_major() -> u64 {
    Version::parse(env!("CARGO_PKG_VERSION"))
        .map(|version| version.major)
        .unwrap_or(0)
}

/// Newest stable release whose major matches `major`, else the newest stable.
fn select_release(releases: &[Release], major: u64) -> Option<&Release> {
    let stable = || {
        releases
            .iter()
            .filter(|release| !release.prerelease && !release.draft)
            .filter_map(|release| parse_tag(&release.tag_name).map(|version| (version, release)))
    };
    stable()
        .clone()
        .filter(|(version, _)| version.major == major)
        .max_by(|a, b| a.0.cmp(&b.0))
        .or_else(|| stable().max_by(|a, b| a.0.cmp(&b.0)))
        .map(|(_, release)| release)
}

fn parse_tag(tag: &str) -> Option<Version> {
    Version::parse(tag.strip_prefix('v').unwrap_or(tag)).ok()
}

fn read_installed_version(directory: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(directory.join(".metadata.json")).ok()?;
    serde_json::from_str::<Metadata>(&raw).ok().map(|meta| meta.version)
}

fn write_metadata(directory: &Path, version: &str) -> Result<(), String> {
    let metadata = Metadata {
        version: version.to_string(),
        source: format!("github:{CORE_REPOSITORY}"),
    };
    let json = serde_json::to_vec_pretty(&metadata).map_err(|error| error.to_string())?;
    std::fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    std::fs::write(directory.join(".metadata.json"), json).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, prerelease: bool) -> Release {
        Release {
            tag_name: tag.to_string(),
            prerelease,
            draft: false,
            assets: Vec::new(),
        }
    }

    #[test]
    fn maps_bundle_manifest_fonts_and_wasm() {
        assert_eq!(extension_path("index.js"), Some(PathBuf::from("index.js")));
        assert_eq!(
            extension_path("pane-manifest.toml"),
            Some(PathBuf::from("pane-manifest.toml"))
        );
        assert_eq!(
            extension_path("JetBrainsMono-Bold.ttf"),
            Some(PathBuf::from("assets/JetBrainsMono-Bold.ttf"))
        );
        assert_eq!(
            extension_path("terminal.wasm"),
            Some(PathBuf::from("assets/terminal.wasm"))
        );
        assert_eq!(extension_path("base-macos"), None);
        assert_eq!(extension_path("zem-addon-manifest.toml"), None);
    }

    #[test]
    fn prefers_matching_major_then_newest() {
        let releases = vec![
            release("v0.9.0", false),
            release("v1.0.0", false),
            release("v1.1.0", false),
            release("v2.0.0", false),
            release("v2.1.0-rc.1", true),
        ];
        // A matching major always wins, even over a higher one.
        assert_eq!(select_release(&releases, 0).unwrap().tag_name, "v0.9.0");
        assert_eq!(select_release(&releases, 1).unwrap().tag_name, "v1.1.0");
        // Prereleases never win.
        assert_eq!(select_release(&releases, 2).unwrap().tag_name, "v2.0.0");
        // With no matching major, fall back to the newest stable.
        assert_eq!(select_release(&releases, 9).unwrap().tag_name, "v2.0.0");
    }

    #[test]
    fn ignores_malformed_tags() {
        let releases = vec![release("nightly", false), release("v1.2.3", false)];
        assert_eq!(select_release(&releases, 9).unwrap().tag_name, "v1.2.3");
    }
}
