use std::collections::HashMap;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use maal_common::addon_types::{
    AddonCommandDef, AddonCommandInput, AddonCommandOutput, AddonInfo, AddonManifest,
    AddonPaneContext, AddonWorkspaceContext,
};
use maal_common::types::{Pane, Workspace};

use crate::addon_wasm::WasmAddon;

pub struct AddonManager {
    addons_dir: PathBuf,
    addons: HashMap<String, LoadedAddon>,
}

struct LoadedAddon {
    manifest: AddonManifest,
    instance: WasmAddon,
}

impl AddonManager {
    pub fn new(addons_dir: PathBuf) -> Self {
        Self {
            addons_dir,
            addons: HashMap::new(),
        }
    }

    pub fn load_all(&mut self) -> Result<()> {
        if !self.addons_dir.exists() {
            tracing::info!(
                "Addons directory does not exist: {}",
                self.addons_dir.display()
            );
            return Ok(());
        }

        let entries = std::fs::read_dir(&self.addons_dir)
            .context("failed to read addons directory")?;

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            match self.load_addon(&path) {
                Ok(name) => {
                    tracing::info!("Loaded addon: {}", name);
                }
                Err(e) => {
                    let dir_name = path
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| "unknown".to_string());
                    tracing::warn!("Failed to load addon '{}': {}", dir_name, e);
                }
            }
        }

        tracing::info!("Loaded {} addon(s)", self.addons.len());
        Ok(())
    }

    fn load_addon(&mut self, addon_dir: &Path) -> Result<String> {
        let manifest_path = addon_dir.join("manifest.json");
        let manifest_str = std::fs::read_to_string(&manifest_path)
            .context(format!("failed to read {}", manifest_path.display()))?;
        let mut manifest: AddonManifest =
            serde_json::from_str(&manifest_str).context("failed to parse manifest.json")?;

        let wasm_path = addon_dir.join(&manifest.wasm_file);
        if !wasm_path.exists() {
            anyhow::bail!(
                "WASM file not found: {}",
                wasm_path.display()
            );
        }

        let wasm_bytes = std::fs::read(&wasm_path)
            .context(format!("failed to read {}", wasm_path.display()))?;

        let instance = WasmAddon::new(&wasm_bytes, manifest.allowed_commands.clone())
            .context("failed to instantiate WASM module")?;

        // Set addon_name on each command
        for cmd in &mut manifest.commands {
            cmd.addon_name = manifest.name.clone();
        }

        let name = manifest.name.clone();
        self.addons.insert(
            name.clone(),
            LoadedAddon { manifest, instance },
        );

        Ok(name)
    }

    pub fn list_addons(&self) -> Vec<AddonInfo> {
        self.addons
            .values()
            .map(|a| AddonInfo {
                manifest: a.manifest.clone(),
                loaded: true,
                error: None,
            })
            .collect()
    }

    pub fn get_commands_for_kind(&self, kind: &str) -> Vec<AddonCommandDef> {
        self.addons
            .values()
            .filter(|a| a.manifest.pane_kinds.iter().any(|k| k == kind))
            .flat_map(|a| a.manifest.commands.clone())
            .collect()
    }

    pub fn get_addon_for_command(&self, command: &str) -> Option<(&AddonManifest, &WasmAddon)> {
        for addon in self.addons.values() {
            if addon.manifest.commands.iter().any(|c| c.name == command) {
                return Some((&addon.manifest, &addon.instance));
            }
        }
        None
    }

    pub fn execute_command(
        &mut self,
        pane: &Pane,
        workspace: &Workspace,
        command: &str,
        params: serde_json::Value,
    ) -> Result<AddonCommandOutput> {
        let manifest = self
            .addons
            .values()
            .find(|a| a.manifest.commands.iter().any(|c| c.name == command))
            .map(|a| &a.manifest)
            .ok_or_else(|| anyhow::anyhow!("no addon provides command '{}'", command))?;

        // Verify the command belongs to this pane kind
        if !manifest.pane_kinds.iter().any(|k| k == &pane.kind) {
            anyhow::bail!(
                "command '{}' does not support pane kind '{}'",
                command,
                pane.kind
            );
        }

        let addon = self.addons.values_mut()
            .find(|a| a.manifest.commands.iter().any(|c| c.name == command))
            .ok_or_else(|| anyhow::anyhow!("no addon provides command '{}'", command))?;

        let input = AddonCommandInput {
            command: command.to_string(),
            params,
            pane: AddonPaneContext {
                uuid: pane.uuid.clone(),
                workspace_uuid: pane.workspace_uuid.clone(),
                kind: pane.kind.clone(),
                name: pane.name.clone(),
                cwd: pane.cwd.clone(),
                status: pane.status.to_string(),
                extra: pane.extra.clone(),
            },
            workspace: AddonWorkspaceContext {
                uuid: workspace.uuid.clone(),
                server_uuid: workspace.server_uuid.clone(),
                name: workspace.name.clone(),
                cwd: workspace.cwd.clone(),
                icon: workspace.icon.clone(),
            },
        };

        addon.instance.execute(&input)
    }

    pub fn reload(&mut self) -> Result<()> {
        self.addons.clear();
        self.load_all()
    }
}
