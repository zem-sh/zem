//! Install pane extensions into `~/.zem/extensions` from GitHub releases.
//!
//! The zem server handles addons only; the desktop shell is the host that owns
//! the web client's pane extensions. On startup (and on demand) we make sure the
//! `sh.zem.base` extension is present in `~/.zem/extensions/sh.zem.base` so the
//! gateway in [`crate::extensions`] can serve a complete bundle. Any other
//! extension is installed the same way, by `owner/repo` release.
//!
//! A release publishes the bundle (`index.js`), its extension manifest, the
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

/// Result of a successful host-side extension install.
#[derive(Serialize)]
pub struct InstalledExtension {
    pub id: String,
    pub version: String,
    pub files: usize,
}

/// Install the core extension in the background. Called during app setup.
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
    install_release(CORE_REPOSITORY, None, Some(zem_major()))
}

/// Download and write an extension release (`owner/repo`, optional tag) into
/// `~/.zem/extensions/<id>`, where `<id>` comes from the release's
/// `extension-manifest.toml`.
///
/// Downloads everything into memory first, so a partial network failure never
/// leaves a half-written extension behind.
pub fn install_source(source: &str, tag: Option<&str>) -> Result<InstalledExtension, String> {
    // Only the core release is pinned to the app's major version; a
    // third-party release is simply the newest stable one.
    let major = if source == CORE_REPOSITORY { Some(zem_major()) } else { None };
    install_release(source, tag, major)
}

fn install_release(
    repository: &str,
    tag: Option<&str>,
    major: Option<u64>,
) -> Result<InstalledExtension, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| error.to_string())?;

    let url = format!("https://api.github.com/repos/{repository}/releases?per_page=100");
    let releases: Vec<Release> = client
        .get(url)
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .map_err(|error| format!("failed to list releases: {error}"))?
        .json()
        .map_err(|error| format!("failed to parse releases: {error}"))?;

    let release = match tag {
        // An explicit tag installs exactly that release.
        Some(tag) => releases
            .iter()
            .find(|release| release.tag_name == tag)
            .ok_or_else(|| format!("release {tag} not found in {repository}"))?,
        None => select_release(&releases, major)
            .ok_or_else(|| format!("no compatible release found for {repository}"))?,
    };

    // The extension id lives in the release's manifest, so download that one
    // small asset first to know where the rest belongs.
    let mut files: Vec<(PathBuf, Vec<u8>)> = Vec::new();
    let mut manifest: Option<String> = None;
    if let Some(asset) = release.assets.iter().find(|a| a.name == "extension-manifest.toml") {
        let bytes = client
            .get(&asset.browser_download_url)
            .send()
            .and_then(reqwest::blocking::Response::error_for_status)
            .map_err(|error| format!("failed to download {}: {error}", asset.name))?
            .bytes()
            .map_err(|error| format!("failed to read {}: {error}", asset.name))?
            .to_vec();
        manifest = Some(String::from_utf8_lossy(&bytes).into_owned());
        files.push((PathBuf::from("extension-manifest.toml"), bytes));
    }

    // The manifest names the extension (and thus the install directory).
    // Older core releases predate the manifest asset; only they may fall back
    // to the built-in core id.
    let id = match manifest.as_deref().and_then(manifest_id) {
        Some(id) => id,
        None if repository == CORE_REPOSITORY => CORE_EXTENSION_ID.to_string(),
        None => {
            return Err(format!(
                "release {} has no extension-manifest.toml",
                release.tag_name
            ))
        }
    };
    validate_extension_id(&id)?;

    let directory = extensions_dir().join(&id);
    // Skip when the same release is already installed.
    if read_installed_version(&directory).as_deref() == Some(release.tag_name.as_str())
        && directory.join("index.js").exists()
    {
        return Ok(InstalledExtension { id, version: release.tag_name.clone(), files: 0 });
    }

    // Download everything before writing so a partial network failure never
    // leaves a half-written extension behind (the gateway would serve the
    // broken result).
    for asset in &release.assets {
        if asset.name == "extension-manifest.toml" {
            continue; // already downloaded above
        }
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
    write_metadata(&directory, repository, &release.tag_name)?;

    eprintln!(
        "zem: installed extension {id}@{} ({} files)",
        release.tag_name,
        files.len()
    );
    Ok(InstalledExtension { id, version: release.tag_name.clone(), files: files.len() })
}

/// Remove an installed extension directory. The core extension is protected:
/// the app cannot work without it and the startup install would undo the
/// removal anyway.
pub fn uninstall(extension_id: &str) -> Result<(), String> {
    validate_extension_id(extension_id)?;
    if extension_id == CORE_EXTENSION_ID {
        return Err("the core extension cannot be uninstalled".to_string());
    }
    let directory = extensions_dir().join(extension_id);
    if !directory.exists() {
        return Ok(()); // nothing installed on this host — already uninstalled
    }
    std::fs::remove_dir_all(&directory).map_err(|error| error.to_string())?;
    eprintln!("zem: uninstalled extension {extension_id}");
    Ok(())
}

/// An extension id is a directory name under `~/.zem/extensions`; only plain
/// reverse-domain or package-style names are accepted.
fn validate_extension_id(id: &str) -> Result<(), String> {
    let valid = !id.is_empty()
        && !id.starts_with('.')
        && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        && !id.contains("..");
    if valid {
        Ok(())
    } else {
        Err(format!("invalid extension id: {id}"))
    }
}

/// The `id = "…"` field of an extension manifest.
fn manifest_id(raw: &str) -> Option<String> {
    for line in raw.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("id").map(str::trim) {
            if let Some(value) = rest.strip_prefix('=').map(str::trim) {
                let value = value.trim_matches('"');
                if !value.is_empty() {
                    return Some(value.to_string());
                }
            }
        }
    }
    None
}

/// Map a release asset name to its path inside the extension directory.
fn extension_path(name: &str) -> Option<PathBuf> {
    match name {
        "index.js" => Some(PathBuf::from("index.js")),
        "extension-manifest.toml" => Some(PathBuf::from("extension-manifest.toml")),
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

/// Newest stable release whose major matches `major` (when given), else the
/// newest stable.
fn select_release(releases: &[Release], major: Option<u64>) -> Option<&Release> {
    let stable = || {
        releases
            .iter()
            .filter(|release| !release.prerelease && !release.draft)
            .filter_map(|release| parse_tag(&release.tag_name).map(|version| (version, release)))
    };
    let matching = major.and_then(|major| {
        stable()
            .clone()
            .filter(|(version, _)| version.major == major)
            .max_by(|a, b| a.0.cmp(&b.0))
    });
    matching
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

fn write_metadata(directory: &Path, repository: &str, version: &str) -> Result<(), String> {
    let metadata = Metadata {
        version: version.to_string(),
        source: format!("github:{repository}"),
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
            extension_path("extension-manifest.toml"),
            Some(PathBuf::from("extension-manifest.toml"))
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
        assert_eq!(select_release(&releases, Some(0)).unwrap().tag_name, "v0.9.0");
        assert_eq!(select_release(&releases, Some(1)).unwrap().tag_name, "v1.1.0");
        // Prereleases never win.
        assert_eq!(select_release(&releases, Some(2)).unwrap().tag_name, "v2.0.0");
        // With no matching major, fall back to the newest stable.
        assert_eq!(select_release(&releases, Some(9)).unwrap().tag_name, "v2.0.0");
    }

    #[test]
    fn ignores_malformed_tags() {
        let releases = vec![release("nightly", false), release("v1.2.3", false)];
        assert_eq!(select_release(&releases, Some(9)).unwrap().tag_name, "v1.2.3");
        assert_eq!(select_release(&releases, None).unwrap().tag_name, "v1.2.3");
    }

    #[test]
    fn reads_id_from_manifest() {
        let raw = "[extension]\nname = \"Base\"\nid = \"sh.zem.base\"\nversion = \"1.0.0\"\n";
        assert_eq!(manifest_id(raw).as_deref(), Some("sh.zem.base"));
        assert_eq!(manifest_id("no id here"), None);
    }

    #[test]
    fn rejects_path_like_ids() {
        assert!(validate_extension_id("sh.zem.base").is_ok());
        assert!(validate_extension_id("my-ext_1").is_ok());
        assert!(validate_extension_id("../escape").is_err());
        assert!(validate_extension_id("a/b").is_err());
        assert!(validate_extension_id("..").is_err());
        assert!(validate_extension_id(".hidden").is_err());
        assert!(validate_extension_id("").is_err());
    }
}
