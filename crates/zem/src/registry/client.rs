use anyhow::{anyhow, Result};
use std::path::Path;

use super::types::{AddonSource, GitHubRelease};

pub struct RegistryClient {
    pub(crate) http_client: reqwest::Client,
}

impl RegistryClient {
    pub fn new() -> Self {
        Self {
            http_client: reqwest::Client::new(),
        }
    }

    pub async fn fetch_release(&self, source: &AddonSource) -> Result<GitHubRelease> {
        let (owner, repo, version) = match source {
            AddonSource::GitHub {
                owner,
                repo,
                version,
            } => (owner, repo, version),
            _ => return Err(anyhow!("Not a GitHub source")),
        };

        let url = if let Some(ref version) = version {
            format!(
                "https://api.github.com/repos/{}/{}/releases/tags/v{}",
                owner, repo, version
            )
        } else {
            format!(
                "https://api.github.com/repos/{}/{}/releases/latest",
                owner, repo
            )
        };

        let resp = self
            .http_client
            .get(&url)
            .header("User-Agent", "zem-addon-manager")
            .header("Accept", "application/vnd.github.v3+json")
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Failed to fetch release: {} - {}", status, body));
        }

        let release: GitHubRelease = resp.json().await?;
        Ok(release)
    }

    /// List a repository's releases (newest first, up to 100 — GitHub's max
    /// per page). Used to pick the release that matches the server's own
    /// version line when a repo publishes several major series.
    pub async fn fetch_releases(&self, owner: &str, repo: &str) -> Result<Vec<GitHubRelease>> {
        let url = format!(
            "https://api.github.com/repos/{}/{}/releases?per_page=100",
            owner, repo
        );

        let resp = self
            .http_client
            .get(&url)
            .header("User-Agent", "zem-addon-manager")
            .header("Accept", "application/vnd.github.v3+json")
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Failed to list releases: {} - {}", status, body));
        }

        Ok(resp.json().await?)
    }

    pub fn find_platform_asset<'a>(
        &self,
        release: &'a GitHubRelease,
        addon_name: &str,
    ) -> Result<&'a super::types::GitHubReleaseAsset> {
        let platform = std::env::consts::OS;
        let pattern = format!("{}-{}", addon_name, platform);

        for asset in &release.assets {
            if asset.name == pattern {
                return Ok(asset);
            }
        }

        Err(anyhow!(
            "No compatible asset found for platform '{}'. Available: [{}]",
            platform,
            release
                .assets
                .iter()
                .map(|a| a.name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ))
    }

    pub fn find_manifest_asset<'a>(
        &self,
        release: &'a GitHubRelease,
    ) -> Result<&'a super::types::GitHubReleaseAsset> {
        for asset in &release.assets {
            if asset.name == "zem-addon-manifest.toml" {
                return Ok(asset);
            }
        }

        Err(anyhow!(
            "zem-addon-manifest.toml not found in release. Available: [{}]",
            release
                .assets
                .iter()
                .map(|a| a.name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ))
    }

    pub async fn download_file(&self, url: &str, dest_path: &Path) -> Result<()> {
        let resp = self.http_client.get(url).send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!("Failed to download: {}", resp.status()));
        }

        let bytes = resp.bytes().await?;
        std::fs::write(dest_path, &bytes)?;

        Ok(())
    }

    pub async fn download_binary(&self, url: &str, dest_path: &Path) -> Result<()> {
        self.download_file(url, dest_path).await?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = std::fs::metadata(dest_path)?.permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(dest_path, perms)?;
        }

        Ok(())
    }
}
