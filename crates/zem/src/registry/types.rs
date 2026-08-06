use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct GitHubRelease {
    pub tag_name: String,
    pub assets: Vec<GitHubReleaseAsset>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GitHubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum AddonSource {
    Local(std::path::PathBuf),
    GitHub {
        owner: String,
        repo: String,
        version: Option<String>,
    },
}

impl AddonSource {
    pub fn parse(source: &str) -> Result<Self, String> {
        if source.starts_with('/') || source.starts_with("./") || source.starts_with("~/") {
            let path = if source.starts_with("~/") {
                let home = std::env::var("HOME").map_err(|e| format!("Cannot get HOME: {}", e))?;
                std::path::PathBuf::from(home).join(&source[2..])
            } else {
                std::path::PathBuf::from(source)
            };
            return Ok(Self::Local(path));
        }

        let parts: Vec<&str> = source.split('@').collect();
        let repo_part = parts[0];
        let version = if parts.len() > 1 {
            Some(parts[1].to_string())
        } else {
            None
        };

        let repo_parts: Vec<&str> = repo_part.split('/').collect();
        if repo_parts.len() != 2 {
            return Err(format!(
                "Invalid source format: '{}'. Expected 'owner/repo', 'owner/repo@version', or /path/to/manifest.toml",
                source
            ));
        }

        Ok(Self::GitHub {
            owner: repo_parts[0].to_string(),
            repo: repo_parts[1].to_string(),
            version,
        })
    }
}
