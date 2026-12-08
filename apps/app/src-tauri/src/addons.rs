//! Installed addon discovery and GitHub release update checks for the tray.
//!
//! Installed addons are read from their manifests in `~/.zem/addon`; the
//! GitHub source of each addon lives in the server's `addon_registry` table,
//! so update checks open `~/.zem/zem.db` read-only.

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use serde::Deserialize;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};


const MANIFEST_FILE: &str = "manifest.toml";
const ADDON_DIR: &str = "addon";
const DATABASE_FILE: &str = "zem.db";

#[derive(Debug, Clone, Deserialize)]
pub struct AddonManifest {
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub license: String,
}

impl AddonManifest {
    fn load(dir: &Path) -> Option<Self> {
        let content = std::fs::read_to_string(dir.join(MANIFEST_FILE)).ok()?;
        toml::from_str(&content).ok()
    }
}

/// Manifests of the installed addons, sorted by name.
pub fn installed() -> Vec<AddonManifest> {
    let mut addons = Vec::new();
    if let Ok(entries) = std::fs::read_dir(zem_web::connections::data_dir().join(ADDON_DIR)) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if let Some(manifest) = AddonManifest::load(&path) {
                    addons.push(manifest);
                }
            }
        }
    }
    addons.sort_by(|a, b| a.name.cmp(&b.name));
    addons
}

/// Latest-known release tag per addon name. `None` means the check failed or
/// the addon isn't GitHub-sourced.
pub async fn check_updates() -> HashMap<String, Option<String>> {
    let mut updates: HashMap<String, Option<String>> = HashMap::new();

    let db_path = zem_web::connections::data_dir().join(DATABASE_FILE);
    if !db_path.exists() {
        return updates;
    }

    let options = SqliteConnectOptions::new()
        .filename(&db_path)
        .read_only(true)
        .busy_timeout(Duration::from_secs(3))
        .create_if_missing(false);
    let Ok(pool) = SqlitePoolOptions::new().connect_with(options).await else {
        return updates;
    };

    let Ok(rows) = sqlx::query_as::<_, (String, String, String)>(
        "SELECT name, source, source_url FROM addon_registry",
    )
    .fetch_all(&pool)
    .await
    else {
        return updates;
    };

    for (name, source, source_url) in rows {
        if source != "github" || source_url.is_empty() {
            updates.insert(name, None);
            continue;
        }
        let bare = source_url
            .trim_start_matches("https://github.com/")
            .trim_start_matches("http://github.com/")
            .trim_end_matches('/');
        updates.insert(name, latest_github_release(bare).await);
    }

    updates
}

async fn latest_github_release(source: &str) -> Option<String> {
    let mut parts = source.split('/');
    let owner = parts.next()?;
    let repo = parts.next()?;
    if owner.is_empty() || repo.is_empty() || parts.next().is_some() {
        return None;
    }

    let response = reqwest::Client::new()
        .get(format!(
            "https://api.github.com/repos/{owner}/{repo}/releases/latest"
        ))
        .header("User-Agent", "zem")
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }

    response
        .json::<serde_json::Value>()
        .await
        .ok()?
        .get("tag_name")
        .and_then(|tag| tag.as_str())
        .map(str::to_owned)
}

/// A stable string identifying the current addon set and update status, used
/// to detect when the "Add-ons" submenu needs rebuilding.
pub fn fingerprint(
    addons: &[AddonManifest],
    updates: &HashMap<String, Option<String>>,
) -> String {
    use std::fmt::Write;

    let mut fingerprint = String::new();
    for addon in addons {
        let latest = updates
            .get(&addon.name)
            .and_then(|update| update.as_deref())
            .unwrap_or("?");
        let _ = writeln!(
            fingerprint,
            "{}|{}|{}|{}|{}|{}",
            addon.name, addon.version, addon.author, addon.description, addon.license, latest
        );
    }
    fingerprint
}

/// Strip a leading "v" from a version tag, e.g. "v1.2.3" → "1.2.3".
pub fn normalize_version(tag: &str) -> &str {
    tag.trim_start_matches('v')
}

/// Whether `a` is a newer dot-separated version than `b`. Falls back to plain
/// string comparison for odd formats.
pub fn version_newer(a: &str, b: &str) -> bool {
    let a = normalize_version(a);
    let b = normalize_version(b);
    let a_parts: Vec<u64> = a.split('.').filter_map(|part| part.parse().ok()).collect();
    let b_parts: Vec<u64> = b.split('.').filter_map(|part| part.parse().ok()).collect();
    let a_numeric = a_parts.len() == a.split('.').count();
    let b_numeric = b_parts.len() == b.split('.').count();
    if a_numeric && b_numeric {
        for (x, y) in a_parts.iter().zip(b_parts.iter()) {
            if x != y {
                return x > y;
            }
        }
        a_parts.len() > b_parts.len()
    } else {
        a > b
    }
}

/// Update status line for an addon. `status` is `Some(latest_tag)` when a check
/// ran and returned a tag, `Some(None)` when the check ran but found nothing,
/// and `None` when the addon was not part of a check (built-in addon, or the
/// registry could not be read).
pub fn update_line(status: Option<&Option<String>>, installed: &str) -> String {
    match status {
        Some(Some(tag)) if version_newer(tag, installed) => {
            format!("Update: available — v{}", normalize_version(tag))
        }
        Some(Some(_)) => "Update: up to date".to_string(),
        Some(None) => "Update: unknown".to_string(),
        None => "Update: n/a (built-in)".to_string(),
    }
}
