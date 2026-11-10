pub mod client;
pub mod types;

use anyhow::{anyhow, Result};
use std::path::{Path, PathBuf};
use uuid::Uuid;

use client::RegistryClient;
use types::AddonSource;

use crate::addon_manager::manifest::AddonManifest;
use crate::db::addon::AddonRegistryEntry;

pub struct Registry {
    client: RegistryClient,
    addons_dir: PathBuf,
}

struct StagingDir(PathBuf);

impl StagingDir {
    fn create(root: &Path) -> Result<Self> {
        std::fs::create_dir_all(root)?;
        let path = root.join(format!(".addon-install-{}", Uuid::new_v4()));
        std::fs::create_dir(&path)?;
        Ok(Self(path))
    }

    fn path(&self) -> &Path {
        &self.0
    }

    fn activate(self, target: &Path) -> Result<DirectorySwap> {
        let backup = target.with_file_name(format!(
            ".{}.backup-{}",
            target
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("addon"),
            Uuid::new_v4()
        ));
        let had_target = target.exists();
        if had_target {
            std::fs::rename(target, &backup)?;
        }
        if let Err(error) = std::fs::rename(&self.0, target) {
            if had_target {
                let _ = std::fs::rename(&backup, target);
            }
            return Err(error.into());
        }
        Ok(DirectorySwap {
            target: target.to_path_buf(),
            backup: had_target.then_some(backup),
            committed: false,
        })
    }
}

impl Drop for StagingDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct DirectorySwap {
    target: PathBuf,
    backup: Option<PathBuf>,
    committed: bool,
}

impl DirectorySwap {
    fn commit(mut self) {
        self.committed = true;
    }
}

impl Drop for DirectorySwap {
    fn drop(&mut self) {
        if self.committed {
            if let Some(backup) = &self.backup {
                let _ = std::fs::remove_dir_all(backup);
            }
            return;
        }
        let _ = std::fs::remove_dir_all(&self.target);
        if let Some(backup) = &self.backup {
            let _ = std::fs::rename(backup, &self.target);
        }
    }
}

impl Registry {
    pub fn new(addons_dir: PathBuf) -> Self {
        Self {
            client: RegistryClient::new(),
            addons_dir,
        }
    }

    pub async fn install_addon(
        &self,
        source: &str,
        db: &crate::db::Database,
    ) -> Result<AddonRegistryEntry> {
        let parsed = AddonSource::parse(source).map_err(|e| anyhow!(e))?;

        match &parsed {
            AddonSource::Local(path) => self.install_from_local(path, db).await,
            AddonSource::GitHub { .. } => self.install_from_github(&parsed, db).await,
        }
    }

    async fn install_from_local(
        &self,
        manifest_path: &Path,
        db: &crate::db::Database,
    ) -> Result<AddonRegistryEntry> {
        if !manifest_path.exists() {
            return Err(anyhow!(
                "Manifest file does not exist: {}",
                manifest_path.display()
            ));
        }

        let manifest_dir = manifest_path
            .parent()
            .ok_or_else(|| anyhow!("Cannot determine manifest directory"))?;

        let manifest = AddonManifest::load(manifest_dir)
            .map_err(|e| anyhow!("Failed to load manifest: {}", e))?;
        manifest
            .validate_compatibility()
            .map_err(|e| anyhow!("Addon '{}' is incompatible: {}", manifest.id, e))?;

        let staging = StagingDir::create(&self.addons_dir)?;

        std::fs::copy(manifest_path, staging.path().join("manifest.toml"))?;

        let binary_path = manifest.executable_path(manifest_dir);
        if binary_path.exists() {
            std::fs::copy(&binary_path, staging.path().join("addon"))?;

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let dest_binary = staging.path().join("addon");
                let mut perms = std::fs::metadata(&dest_binary)?.permissions();
                perms.set_mode(0o755);
                std::fs::set_permissions(&dest_binary, perms)?;
            }
        } else {
            return Err(anyhow!(
                "Addon binary not found at {}",
                binary_path.display()
            ));
        }

        let entry = AddonRegistryEntry {
            id: manifest.id.clone(),
            name: manifest.name.clone(),
            version: manifest.version.clone(),
            description: manifest.description.clone(),
            author: manifest.author.clone(),
            homepage: manifest.homepage.clone(),
            license: manifest.license.clone(),
            min_zem_version: manifest.min_zem_version.clone(),
            platforms: manifest.platforms.clone(),
            source: "local".to_string(),
            source_url: manifest_path.to_string_lossy().to_string(),
            installed_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
        };

        let swap = staging.activate(&self.addons_dir.join(&manifest.name))?;
        db.install_addon(&entry).await?;
        swap.commit();

        Ok(entry)
    }

    async fn install_from_github(
        &self,
        source: &AddonSource,
        db: &crate::db::Database,
    ) -> Result<AddonRegistryEntry> {
        let release = self.client.fetch_release(source).await?;

        let (owner, repo) = match source {
            AddonSource::GitHub { owner, repo, .. } => (owner.clone(), repo.clone()),
            _ => return Err(anyhow!("Invalid source type")),
        };

        let addon_name = self.infer_addon_name(&release, &repo);
        let asset = self.client.find_platform_asset(&release, &addon_name)?;
        let manifest_asset = self.client.find_manifest_asset(&release)?;

        let staging = StagingDir::create(&self.addons_dir)?;

        let binary_path = staging.path().join("addon");
        self.client
            .download_binary(&asset.browser_download_url, &binary_path)
            .await?;

        let manifest_path = staging.path().join("manifest.toml");
        self.client
            .download_file(&manifest_asset.browser_download_url, &manifest_path)
            .await?;

        let manifest = AddonManifest::load(staging.path())
            .map_err(|e| anyhow!("Failed to load manifest: {}", e))?;
        manifest
            .validate_compatibility()
            .map_err(|e| anyhow!("Addon '{}' is incompatible: {}", manifest.id, e))?;

        let entry = AddonRegistryEntry {
            id: manifest.id.clone(),
            name: manifest.name.clone(),
            version: manifest.version.clone(),
            description: manifest.description.clone(),
            author: manifest.author.clone(),
            homepage: manifest.homepage.clone(),
            license: manifest.license.clone(),
            min_zem_version: manifest.min_zem_version.clone(),
            platforms: manifest.platforms.clone(),
            source: "github".to_string(),
            source_url: format!("https://github.com/{}/{}", owner, repo),
            installed_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
        };

        let swap = staging.activate(&self.addons_dir.join(&manifest.name))?;
        db.install_addon(&entry).await?;
        swap.commit();

        Ok(entry)
    }

    pub async fn uninstall_addon(&self, id: &str, db: &crate::db::Database) -> Result<()> {
        let entry = db
            .get_installed_addon(id)
            .await?
            .ok_or_else(|| anyhow!("Addon '{}' not found in registry", id))?;

        if entry.source == "core" {
            return Err(anyhow!("Cannot uninstall core addon '{}'", id));
        }

        let addon_dir = self.addons_dir.join(&entry.name);
        if addon_dir.exists() {
            std::fs::remove_dir_all(&addon_dir)?;
        }

        db.uninstall_addon(id).await?;

        Ok(())
    }

    pub async fn update_addon(
        &self,
        id: &str,
        db: &crate::db::Database,
    ) -> Result<AddonRegistryEntry> {
        let existing = db
            .get_installed_addon(id)
            .await?
            .ok_or_else(|| anyhow!("Addon '{}' not found in registry", id))?;

        if existing.source == "core" {
            return Err(anyhow!("Cannot update core addon '{}'", id));
        }

        if existing.source == "local" {
            return Err(anyhow!(
                "Cannot update local addon '{}'. Reinstall from source.",
                id
            ));
        }

        let source = AddonSource::parse(&existing.source_url).map_err(|e| anyhow!(e))?;

        let release = self.client.fetch_release(&source).await?;
        let asset = self.client.find_platform_asset(&release, &existing.name)?;
        let manifest_asset = self.client.find_manifest_asset(&release)?;

        let staging = StagingDir::create(&self.addons_dir)?;

        let binary_path = staging.path().join("addon");
        self.client
            .download_binary(&asset.browser_download_url, &binary_path)
            .await?;

        let manifest_path = staging.path().join("manifest.toml");
        self.client
            .download_file(&manifest_asset.browser_download_url, &manifest_path)
            .await?;

        let manifest = AddonManifest::load(staging.path())
            .map_err(|e| anyhow!("Failed to load manifest: {}", e))?;
        manifest
            .validate_compatibility()
            .map_err(|e| anyhow!("Addon '{}' is incompatible: {}", manifest.id, e))?;
        if manifest.id != existing.id || manifest.name != existing.name {
            return Err(anyhow!(
                "Update changed addon identity from '{}' ({}) to '{}' ({})",
                existing.name,
                existing.id,
                manifest.name,
                manifest.id
            ));
        }

        let entry = AddonRegistryEntry {
            id: manifest.id.clone(),
            name: manifest.name.clone(),
            version: manifest.version.clone(),
            description: manifest.description.clone(),
            author: manifest.author.clone(),
            homepage: manifest.homepage.clone(),
            license: manifest.license.clone(),
            min_zem_version: manifest.min_zem_version.clone(),
            platforms: manifest.platforms.clone(),
            source: existing.source,
            source_url: existing.source_url,
            installed_at: existing.installed_at,
            updated_at: chrono::Utc::now().to_rfc3339(),
        };

        let swap = staging.activate(&self.addons_dir.join(&existing.name))?;
        db.install_addon(&entry).await?;
        swap.commit();

        Ok(entry)
    }

    fn infer_addon_name(&self, release: &types::GitHubRelease, repo: &str) -> String {
        if let Some(asset) = release.assets.first() {
            let name = &asset.name;
            if let Some(pos) = name.rfind('-') {
                let potential_name = &name[..pos];
                if !potential_name.is_empty() {
                    return potential_name.to_string();
                }
            }
        }

        repo.replace("zem-", "").replace("-addon", "")
    }
}
