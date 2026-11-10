//! First-run provisioning of zem's core addon.
//!
//! zem's server ships no panes of its own: the data-driven workspace UI is
//! backed by the `sh.zem.base` addon (server side), published at
//! <https://github.com/zem-sh/base>. Pane *extensions* (the web bundles) are the
//! web app's concern and are never downloaded by the server. Before any addon is
//! loaded, we make sure the core addon is present locally — installing it on
//! first run, or whenever it has been removed.
//!
//! The release is chosen from zem's own version: the newest stable release whose
//! major matches zem's major, falling back to the newest release overall when no
//! release shares that major (e.g. zem `0.x` while base is still `1.x`).

use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use semver::Version;

use crate::addon_manager::manifest::AddonManifest;
use crate::addon_manager::CORE_ADDON_ID;
use crate::db::Database;
use crate::registry::client::RegistryClient;
use crate::registry::types::GitHubRelease;
use crate::registry::Registry;

/// GitHub repository (`owner/repo`) that publishes the core addon.
const CORE_REPO: &str = "zem-sh/base";

/// zem's own version, as compiled in.
fn zem_version() -> Version {
    Version::parse(env!("CARGO_PKG_VERSION")).expect("CARGO_PKG_VERSION is a valid semver version")
}

/// Ensure the core addon is installed, downloading the matching base release if
/// it is missing. Idempotent and best-effort: it returns an error for the caller
/// to log rather than aborting server startup.
pub async fn ensure_core_addon_installed(addons_dir: &Path, db: &Database) -> Result<()> {
    if installed_core_addon_dir(addons_dir).is_some() {
        tracing::debug!("core addon already installed");
        return Ok(());
    }

    let version = resolve_core_version(&zem_version()).await?;
    tracing::info!(
        "core addon missing — installing {}@{} from github.com/{}",
        CORE_ADDON_ID,
        version,
        CORE_REPO
    );

    Registry::new(addons_dir.to_path_buf())
        .install_addon(&format!("{}@{}", CORE_REPO, version), db)
        .await
        .with_context(|| format!("failed to install core addon from {}", CORE_REPO))?;

    Ok(())
}

/// Newest stable release version for the core repo. Prefers a release whose
/// major matches `major_of_zem`; falls back to the newest release overall.
async fn resolve_core_version(major_of_zem: &Version) -> Result<Version> {
    let (owner, repo) = CORE_REPO
        .split_once('/')
        .ok_or_else(|| anyhow!("invalid core repo '{}'", CORE_REPO))?;

    let releases = RegistryClient::new().fetch_releases(owner, repo).await?;
    select_version(&releases, major_of_zem.major)
        .ok_or_else(|| anyhow!("no usable release found for {}", CORE_REPO))
}

/// Dir of the installed core addon, identified by manifest id (not directory
/// name) and requiring the executable to be present.
fn installed_core_addon_dir(addons_dir: &Path) -> Option<PathBuf> {
    for entry in std::fs::read_dir(addons_dir).ok()?.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Ok(manifest) = AddonManifest::load(&path) else {
            continue;
        };
        if manifest.id == CORE_ADDON_ID
            && manifest.validate_compatibility().is_ok()
            && manifest.executable_path(&path).exists()
        {
            return Some(path);
        }
    }
    None
}

/// Pick the version to install from a repository's releases: the newest stable
/// release whose major equals `major`, or the newest stable release overall.
fn select_version(releases: &[GitHubRelease], major: u64) -> Option<Version> {
    let mut same_major: Option<Version> = None;
    let mut newest: Option<Version> = None;

    for release in releases {
        let Some(version) = parse_tag(&release.tag_name) else {
            continue;
        };
        // Match GitHub's "latest" semantics: skip pre-releases.
        if !version.pre.is_empty() {
            continue;
        }
        if version.major == major && is_newer(&version, same_major.as_ref()) {
            same_major = Some(version.clone());
        }
        if is_newer(&version, newest.as_ref()) {
            newest = Some(version);
        }
    }

    same_major.or(newest)
}

/// Parse a release tag (`v1.2.3` or `1.2.3`) into a version.
fn parse_tag(tag: &str) -> Option<Version> {
    Version::parse(tag.trim_start_matches('v')).ok()
}

fn is_newer(candidate: &Version, current: Option<&Version>) -> bool {
    match current {
        Some(current) => candidate > current,
        None => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str) -> GitHubRelease {
        GitHubRelease {
            tag_name: tag.to_string(),
            assets: Vec::new(),
        }
    }

    #[test]
    fn prefers_newest_release_with_matching_major() {
        // The matching major is found regardless of the order releases arrive
        // in (newest overall may precede the newest matching major).
        let releases = vec![
            release("v1.0.0"),
            release("v2.0.0"),
            release("v1.2.0"),
            release("v1.1.0"),
        ];
        assert_eq!(select_version(&releases, 1), Some(Version::new(1, 2, 0)));
        assert_eq!(select_version(&releases, 2), Some(Version::new(2, 0, 0)));
    }

    #[test]
    fn falls_back_to_newest_when_no_major_match() {
        let releases = vec![release("v1.0.0"), release("v1.2.0")];
        assert_eq!(select_version(&releases, 0), Some(Version::new(1, 2, 0)));
    }

    #[test]
    fn ignores_prereleases_and_unparseable_tags() {
        let releases = vec![
            release("v1.0.0"),
            release("v2.0.0-rc.1"),
            release("nightly"),
        ];
        assert_eq!(select_version(&releases, 1), Some(Version::new(1, 0, 0)));
        assert_eq!(select_version(&releases, 9), Some(Version::new(1, 0, 0)));
    }

    #[test]
    fn parses_tags_with_and_without_v_prefix() {
        assert_eq!(parse_tag("v1.2.3"), Some(Version::new(1, 2, 3)));
        assert_eq!(parse_tag("1.2.3"), Some(Version::new(1, 2, 3)));
        assert_eq!(parse_tag("not-a-version"), None);
    }

    #[test]
    fn empty_release_list_yields_nothing() {
        assert_eq!(select_version(&[], 1), None);
    }
}
