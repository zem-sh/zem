use std::collections::HashMap;
use std::sync::Arc;

use maal_common::pane_addon::{PaneAddon, PaneHandle, CommandAddon};

pub struct PaneGateway {
    addons: Vec<Box<dyn PaneAddon>>,
    kind_to_addon: HashMap<String, usize>,
    command_addons: Vec<Arc<dyn CommandAddon>>,
    kind_to_command: HashMap<String, usize>,
}

impl PaneGateway {
    pub fn new() -> Self {
        Self {
            addons: Vec::new(),
            kind_to_addon: HashMap::new(),
            command_addons: Vec::new(),
            kind_to_command: HashMap::new(),
        }
    }

    pub fn register(&mut self, addon: Box<dyn PaneAddon>) {
        let idx = self.addons.len();
        let kinds = addon.pane_kinds();
        self.addons.push(addon);
        for kind in kinds {
            self.kind_to_addon.insert(kind, idx);
        }
    }

    pub fn register_command(&mut self, addon: Arc<dyn CommandAddon>) {
        let idx = self.command_addons.len();
        let kinds = addon.pane_kinds();
        self.command_addons.push(addon);
        for kind in kinds {
            self.kind_to_command.insert(kind, idx);
        }
    }

    fn addon_for_kind(&self, kind: &str) -> Result<&dyn PaneAddon, String> {
        let idx = self
            .kind_to_addon
            .get(kind)
            .ok_or_else(|| format!("no addon registered for pane kind '{}'", kind))?;
        Ok(self.addons[*idx].as_ref())
    }

    fn command_addon_for_kind(&self, kind: &str) -> Result<Arc<dyn CommandAddon>, String> {
        let idx = self
            .kind_to_command
            .get(kind)
            .ok_or_else(|| format!("no command addon registered for pane kind '{}'", kind))?;
        Ok(self.command_addons[*idx].clone())
    }

    pub async fn spawn_pane(
        &self,
        kind: &str,
        pane_id: i32,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.spawn_pane(pane_id, cwd, cols, rows, env_vars).await
        } else if self.kind_to_command.contains_key(kind) {
            // Command addons don't manage streams; return a no-op handle
            let (tx, _rx) = tokio::sync::broadcast::channel(1);
            Ok(PaneHandle { pane_id, output_tx: tx })
        } else {
            Err(format!("no addon registered for pane kind '{}'", kind))
        }
    }

    pub async fn attach_pane(
        &self,
        kind: &str,
        session_id: i32,
        pane_id: i32,
    ) -> Result<PaneHandle, String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.attach_pane(session_id, pane_id).await
        } else if self.kind_to_command.contains_key(kind) {
            let (tx, _rx) = tokio::sync::broadcast::channel(1);
            Ok(PaneHandle { pane_id, output_tx: tx })
        } else {
            Err(format!("no addon registered for pane kind '{}'", kind))
        }
    }

    pub async fn kill_pane(&self, kind: &str, session_id: i32, pane_id: i32) {
        if let Ok(addon) = self.addon_for_kind(kind) {
            addon.kill_pane(session_id, pane_id).await;
        }
    }

    pub async fn resize_pane(
        &self,
        kind: &str,
        session_id: i32,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.resize_pane(session_id, pane_id, cols, rows, width_px, height_px).await
        } else {
            Ok(())
        }
    }

    pub async fn write_input(&self, kind: &str, pane_id: i32, data: &[u8]) -> Result<(), String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.write_input(pane_id, data).await
        } else {
            Ok(())
        }
    }

    pub fn get_scrollback(&self, kind: &str, pane_id: i32) -> Vec<u8> {
        self.addon_for_kind(kind)
            .map(|a| a.get_scrollback(pane_id))
            .unwrap_or_default()
    }

    pub async fn has_pane(&self, kind: &str, session_id: i32, pane_id: i32) -> bool {
        let idx = match self.kind_to_addon.get(kind) {
            Some(i) => *i,
            None => return false,
        };
        self.addons[idx].has_pane(session_id, pane_id).await
    }

    pub async fn detach_pane(&self, kind: &str, session_id: i32, pane_id: i32) {
        if let Ok(addon) = self.addon_for_kind(kind) {
            addon.detach_pane(session_id, pane_id).await;
        }
    }

    pub async fn execute_command(
        &self,
        kind: &str,
        command: &str,
        params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> Result<serde_json::Value, String> {
        let addon = self.command_addon_for_kind(kind)?;
        let result = addon.execute_command(command, params, pane_id).await;
        serde_json::to_value(result).map_err(|e| e.to_string())
    }

    pub fn list_addon_names(&self) -> Vec<&str> {
        self.addons.iter().map(|a| a.name()).collect()
    }

    pub fn list_command_addon_names(&self) -> Vec<&str> {
        self.command_addons.iter().map(|a| a.name()).collect()
    }

    pub fn get_command_addon_info(&self) -> Vec<(&str, Vec<String>)> {
        self.command_addons.iter()
            .map(|a| (a.name(), a.commands().into_iter().map(|c| c.name).collect()))
            .collect()
    }
}

impl Default for PaneGateway {
    fn default() -> Self {
        Self::new()
    }
}
