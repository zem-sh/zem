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

        // Full GitHub URLs are accepted everywhere a source is taken:
        //   https://github.com/owner/repo[.git][/]
        //   git@github.com:owner/repo.git
        // Normalization happens BEFORE the '@version' split so the '@' in the
        // ssh form is not mistaken for a version separator.
        let repo_part = if let Some(rest) = source
            .strip_prefix("https://github.com/")
            .or_else(|| source.strip_prefix("http://github.com/"))
            .or_else(|| source.strip_prefix("www.github.com/"))
            .or_else(|| source.strip_prefix("github.com/"))
            .or_else(|| source.strip_prefix("git@github.com:"))
        {
            rest.trim_end_matches('/').trim_end_matches(".git")
        } else {
            source
        };

        let parts: Vec<&str> = repo_part.split('@').collect();
        let repo_part = parts[0];
        let version = if parts.len() > 1 {
            Some(parts[1].to_string())
        } else {
            None
        };

        let repo_parts: Vec<&str> = repo_part.split('/').collect();
        if repo_parts.len() != 2 || repo_parts.iter().any(|p| p.is_empty()) {
            return Err(format!(
                "Invalid source format: '{}'. Expected 'owner/repo', 'owner/repo@version', a GitHub URL, or /path/to/manifest.toml",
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

#[cfg(test)]
mod tests {
    use super::AddonSource;

    fn github(source: &str) -> (String, String, Option<String>) {
        match AddonSource::parse(source).expect("should parse") {
            AddonSource::GitHub {
                owner,
                repo,
                version,
            } => (owner, repo, version),
            other => panic!("expected GitHub source, got {:?}", other),
        }
    }

    #[test]
    fn parses_owner_repo_slugs() {
        assert_eq!(
            github("rendinjast/browser-zem"),
            ("rendinjast".into(), "browser-zem".into(), None)
        );
        assert_eq!(
            github("rendinjast/browser-zem@0.1.0"),
            (
                "rendinjast".into(),
                "browser-zem".into(),
                Some("0.1.0".into())
            )
        );
    }

    #[test]
    fn parses_full_github_urls() {
        for source in [
            "https://github.com/rendinjast/browser-zem",
            "http://github.com/rendinjast/browser-zem",
            "www.github.com/rendinjast/browser-zem",
            "github.com/rendinjast/browser-zem",
            "https://github.com/rendinjast/browser-zem.git",
            "https://github.com/rendinjast/browser-zem/",
            "https://github.com/rendinjast/browser-zem.git/",
        ] {
            assert_eq!(
                github(source),
                ("rendinjast".into(), "browser-zem".into(), None),
                "source: {}",
                source
            );
        }
    }

    #[test]
    fn parses_ssh_url_and_url_with_version() {
        // The '@' in the ssh form must not be read as a version separator.
        assert_eq!(
            github("git@github.com:rendinjast/browser-zem.git"),
            ("rendinjast".into(), "browser-zem".into(), None)
        );
        assert_eq!(
            github("https://github.com/rendinjast/browser-zem@0.1.0"),
            (
                "rendinjast".into(),
                "browser-zem".into(),
                Some("0.1.0".into())
            )
        );
    }

    #[test]
    fn parses_local_paths() {
        assert!(matches!(
            AddonSource::parse("/abs/manifest.toml").unwrap(),
            AddonSource::Local(_)
        ));
        assert!(matches!(
            AddonSource::parse("./rel/manifest.toml").unwrap(),
            AddonSource::Local(_)
        ));
        assert!(matches!(
            AddonSource::parse("~/x/manifest.toml").unwrap(),
            AddonSource::Local(_)
        ));
    }

    #[test]
    fn rejects_garbage() {
        assert!(AddonSource::parse("nota source").is_err());
        assert!(AddonSource::parse("https://gitlab.com/owner/repo").is_err());
        assert!(AddonSource::parse("owner/").is_err());
        assert!(AddonSource::parse("owner/repo/extra").is_err());
    }
}
