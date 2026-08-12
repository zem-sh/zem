use crate::registry::client::RegistryClient;
use crate::registry::types::AddonSource;
use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const MANIFEST_FILE: &str = "pane-manifest.toml";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtensionInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub homepage: String,
    pub source: String,
    pub installed_at: String,
    pub panes: Vec<String>,
}

pub struct ExtensionManager {
    extensions_dir: PathBuf,
    client: RegistryClient,
}

impl ExtensionManager {
    pub fn new(extensions_dir: PathBuf) -> Self {
        Self {
            extensions_dir,
            client: RegistryClient::new(),
        }
    }

    /// Scan the extensions directory and list all installed extension manifests.
    pub fn list(&self) -> Vec<ExtensionInfo> {
        let mut extensions = Vec::new();

        let dir = match std::fs::read_dir(&self.extensions_dir) {
            Ok(d) => d,
            Err(_) => return extensions,
        };

        for entry in dir.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }

            let manifest_path = path.join(MANIFEST_FILE);
            if !manifest_path.exists() {
                continue;
            }

            if let Ok(manifest) = Self::read_manifest(&manifest_path) {
                let metadata_path = path.join(".metadata.json");
                let (source, installed_at) = Self::read_metadata(&metadata_path);

                extensions.push(ExtensionInfo {
                    id: manifest.id.clone(),
                    name: manifest.name.clone(),
                    version: manifest.version.clone(),
                    description: manifest.description.clone().unwrap_or_default(),
                    author: manifest.author.clone().unwrap_or_default(),
                    homepage: manifest.homepage.clone().unwrap_or_default(),
                    source,
                    installed_at,
                    panes: manifest.pane.iter().map(|p| p.kind.clone()).collect(),
                });
            }
        }

        extensions.sort_by(|a, b| a.name.cmp(&b.name));
        extensions
    }

    /// Install an extension from a source string.
    /// Supported formats:
    ///   - `github:owner/repo` or `github:owner/repo@version`
    ///   - `npm:package-name` or `npm:package-name@version`
    pub async fn install(&self, source: &str) -> Result<ExtensionInfo> {
        if source.starts_with("npm:") {
            self.install_from_npm(&source[4..]).await
        } else if source.starts_with("github:") {
            self.install_from_github(&source[7..]).await
        } else if source.starts_with("npm/") {
            self.install_from_npm(&source[4..]).await
        } else {
            // Default: treat as github source
            self.install_from_github(source).await
        }
    }

    async fn install_from_npm(&self, pkg_spec: &str) -> Result<ExtensionInfo> {
        let (package_name, version) = parse_npm_spec(pkg_spec);

        // Fetch manifest from esm.sh
        let manifest_url = format!(
            "https://esm.sh/{}@{}/pane-manifest.toml",
            package_name, version
        );
        let manifest_toml = self.fetch_text(&manifest_url).await?;

        // Parse manifest to get the extension id
        let manifest: Manifest = toml::from_str(&manifest_toml)
            .map_err(|e| anyhow!("Failed to parse manifest: {}", e))?;

        let ext_id = &manifest.id;

        // Check if already installed
        let ext_dir = self.extensions_dir.join(ext_id);
        if ext_dir.exists() {
            return Err(anyhow!("Extension '{}' is already installed", ext_id));
        }

        std::fs::create_dir_all(&ext_dir)?;

        // Write manifest
        std::fs::write(ext_dir.join(MANIFEST_FILE), &manifest_toml)?;

        // Download pane.js
        for pane in &manifest.pane {
            let entry_url = format!(
                "https://esm.sh/{}@{}/{}",
                package_name,
                version,
                pane.entry.trim_start_matches("./")
            );
            let js = self.fetch_text(&entry_url).await?;
            let entry_path = ext_dir.join(pane.entry.trim_start_matches("./"));
            if let Some(parent) = entry_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(&entry_path, &js)?;

            // Download pane.css if present
            if let Some(ref style) = pane.style {
                let style_url = format!(
                    "https://esm.sh/{}@{}/{}",
                    package_name,
                    version,
                    style.trim_start_matches("./")
                );
                match self.fetch_text(&style_url).await {
                    Ok(css) => {
                        let style_path = ext_dir.join(style.trim_start_matches("./"));
                        if let Some(parent) = style_path.parent() {
                            std::fs::create_dir_all(parent)?;
                        }
                        std::fs::write(&style_path, &css)?;
                    }
                    Err(e) => {
                        tracing::warn!("Failed to download CSS for {}: {}", ext_id, e);
                    }
                }
            }
        }

        // Write metadata
        let metadata = serde_json::json!({
            "source": format!("npm:{}@{}", package_name, version),
            "installed_at": chrono::Utc::now().to_rfc3339(),
        });
        std::fs::write(
            ext_dir.join(".metadata.json"),
            serde_json::to_string_pretty(&metadata)?,
        )?;

        let pane_kinds: Vec<String> = manifest.pane.iter().map(|p| p.kind.clone()).collect();
        tracing::info!(
            "Installed extension '{}' ({} panes: [{}])",
            ext_id,
            pane_kinds.len(),
            pane_kinds.join(", ")
        );

        Ok(ExtensionInfo {
            id: manifest.id,
            name: manifest.name,
            version: manifest.version,
            description: manifest.description.unwrap_or_default(),
            author: manifest.author.unwrap_or_default(),
            homepage: manifest.homepage.unwrap_or_default(),
            source: format!("npm:{}@{}", package_name, version),
            installed_at: chrono::Utc::now().to_rfc3339(),
            panes: pane_kinds,
        })
    }

    async fn install_from_github(&self, repo_spec: &str) -> Result<ExtensionInfo> {
        let source = AddonSource::parse(repo_spec)
            .map_err(|e| anyhow!("Invalid GitHub source '{}': {}", repo_spec, e))?;

        let release = self.client.fetch_release(&source).await?;

        // Find pane-manifest.toml in release assets
        let manifest_asset = release
            .assets
            .iter()
            .find(|a| a.name == "pane-manifest.toml")
            .ok_or_else(|| {
                anyhow!(
                    "pane-manifest.toml not found in release. Available: [{}]",
                    release
                        .assets
                        .iter()
                        .map(|a| a.name.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                )
            })?;

        // Download and parse manifest
        let temp_path =
            std::env::temp_dir().join(format!("zem-ext-{}.toml", uuid::Uuid::new_v4()));
        self.client
            .download_file(&manifest_asset.browser_download_url, &temp_path)
            .await?;
        let manifest = Self::read_manifest(&temp_path)?;
        let _ = std::fs::remove_file(&temp_path);

        let ext_id = &manifest.id;
        let ext_dir = self.extensions_dir.join(ext_id);
        if ext_dir.exists() {
            return Err(anyhow!("Extension '{}' is already installed", ext_id));
        }

        std::fs::create_dir_all(&ext_dir)?;

        // Download manifest to extension dir
        self.client
            .download_file(
                &manifest_asset.browser_download_url,
                &ext_dir.join(MANIFEST_FILE),
            )
            .await?;

        // Download pane bundles
        for pane in &manifest.pane {
            let entry_name = pane.entry.trim_start_matches("./");
            let entry_asset = release.assets.iter().find(|a| a.name == entry_name)
                .ok_or_else(|| anyhow!("Entry bundle '{}' not found in release assets", entry_name))?;

            let entry_path = ext_dir.join(entry_name);
            if let Some(parent) = entry_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            self.client
                .download_file(&entry_asset.browser_download_url, &entry_path)
                .await?;

            if let Some(ref style) = pane.style {
                let style_name = style.trim_start_matches("./");
                if let Some(style_asset) = release.assets.iter().find(|a| a.name == style_name) {
                    let style_path = ext_dir.join(style_name);
                    if let Some(parent) = style_path.parent() {
                        std::fs::create_dir_all(parent)?;
                    }
                    self.client
                        .download_file(&style_asset.browser_download_url, &style_path)
                        .await?;
                }
            }
        }

        let (owner, repo) = match &source {
            AddonSource::GitHub { owner, repo, .. } => (owner.as_str(), repo.as_str()),
            _ => return Err(anyhow!("Not a GitHub source")),
        };

        let metadata = serde_json::json!({
            "source": format!("github:{}/{}", owner, repo),
            "installed_at": chrono::Utc::now().to_rfc3339(),
        });
        std::fs::write(
            ext_dir.join(".metadata.json"),
            serde_json::to_string_pretty(&metadata)?,
        )?;

        let pane_kinds: Vec<String> = manifest.pane.iter().map(|p| p.kind.clone()).collect();
        tracing::info!(
            "Installed extension '{}' from github:{}/{} ({} panes)",
            ext_id,
            owner,
            repo,
            pane_kinds.len()
        );

        Ok(ExtensionInfo {
            id: manifest.id,
            name: manifest.name,
            version: manifest.version,
            description: manifest.description.unwrap_or_default(),
            author: manifest.author.unwrap_or_default(),
            homepage: manifest.homepage.unwrap_or_default(),
            source: format!("github:{}/{}", owner, repo),
            installed_at: chrono::Utc::now().to_rfc3339(),
            panes: pane_kinds,
        })
    }

    /// Uninstall an extension by its manifest id.
    pub fn uninstall(&self, id: &str) -> Result<()> {
        let ext_dir = self.extensions_dir.join(id);
        if !ext_dir.exists() {
            return Err(anyhow!("Extension '{}' is not installed", id));
        }
        std::fs::remove_dir_all(&ext_dir)?;
        tracing::info!("Uninstalled extension '{}'", id);
        Ok(())
    }

    /// Get the contents of a file within an extension directory.
    pub fn get_file(&self, id: &str, file_path: &str) -> Result<Vec<u8>> {
        let full_path = self.extensions_dir.join(id).join(file_path);

        // Prevent directory traversal
        let canonical = full_path.canonicalize()?;
        let canonical_dir = self.extensions_dir.join(id).canonicalize()?;
        if !canonical.starts_with(&canonical_dir) {
            return Err(anyhow!("Access denied: path escapes extension directory"));
        }

        Ok(std::fs::read(&canonical)?)
    }

    /// Get the parsed manifest for an extension.
    pub fn get_manifest(&self, id: &str) -> Result<Manifest> {
        let manifest_path = self.extensions_dir.join(id).join(MANIFEST_FILE);
        if !manifest_path.exists() {
            return Err(anyhow!("Extension '{}' not found", id));
        }
        Self::read_manifest(&manifest_path)
    }

    fn read_manifest(path: &Path) -> Result<Manifest> {
        let content =
            std::fs::read_to_string(path).map_err(|e| anyhow!("Failed to read manifest: {}", e))?;
        let manifest: Manifest = toml::from_str(&content)
            .map_err(|e| anyhow!("Failed to parse manifest {}: {}", path.display(), e))?;
        Ok(manifest)
    }

    fn read_metadata(path: &Path) -> (String, String) {
        let default_source = "unknown".to_string();
        let default_installed = String::new();

        let Ok(content) = std::fs::read_to_string(path) else {
            return (default_source, default_installed);
        };

        let Ok(meta) = serde_json::from_str::<serde_json::Value>(&content) else {
            return (default_source, default_installed);
        };

        let source = meta
            .get("source")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown")
            .to_string();
        let installed_at = meta
            .get("installed_at")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        (source, installed_at)
    }

    async fn fetch_text(&self, url: &str) -> Result<String> {
        let resp = self
            .client
            .http_client
            .get(url)
            .send()
            .await
            .map_err(|e| anyhow!("Failed to fetch {}: {}", url, e))?;

        if !resp.status().is_success() {
            return Err(anyhow!(
                "Failed to fetch {}: HTTP {}",
                url,
                resp.status()
            ));
        }

        Ok(resp.text().await?)
    }
}

fn parse_npm_spec(spec: &str) -> (&str, &str) {
    if let Some(pos) = spec.rfind('@') {
        if pos > 0 {
            return (&spec[..pos], &spec[pos + 1..]);
        }
    }
    (spec, "latest")
}

// ── Manifest types (mirror of the TS PaneManifest) ──────────────────────

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ManifestPane {
    pub kind: String,
    pub title: String,
    pub icon: String,
    #[serde(default)]
    pub description: Option<String>,
    pub entry: String,
    #[serde(default)]
    pub style: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub homepage: Option<String>,
    #[serde(default)]
    pub license: Option<String>,
    #[serde(default)]
    pub pane: Vec<ManifestPane>,
}
