use std::collections::HashMap;
use ringbuf::{HeapRb, traits::{RingBuffer, Consumer, Observer}};

const DEFAULT_CAPACITY: usize = 10 * 1024 * 1024; // 10MB per pane

struct Pane {
    buffer: HeapRb<u8>,
    pending: Vec<u8>,
    cwd: Option<String>,
}

pub struct ScrollbackManager {
    panes: HashMap<String, Pane>,
    capacity: usize,
}

impl ScrollbackManager {
    pub fn new() -> Self {
        Self {
            panes: HashMap::new(),
            capacity: DEFAULT_CAPACITY,
        }
    }

    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            panes: HashMap::new(),
            capacity,
        }
    }

    pub fn create_buffer(&mut self, pane_uuid: &str) {
        self.panes.entry(pane_uuid.to_string()).or_insert_with(|| Pane {
            buffer: HeapRb::new(self.capacity),
            pending: Vec::new(),
            cwd: None,
        });
    }

    pub fn set_cwd(&mut self, pane_uuid: &str, cwd: &str) {
        if let Some(pane) = self.panes.get_mut(pane_uuid) {
            pane.cwd = Some(cwd.to_string());
        }
    }

    pub fn get_cwd(&self, pane_uuid: &str) -> Option<String> {
        self.panes.get(pane_uuid).and_then(|p| p.cwd.clone())
    }

    pub fn write_output(&mut self, pane_uuid: &str, data: &[u8]) {
        if let Some(pane) = self.panes.get_mut(pane_uuid) {
            pane.buffer.push_slice_overwrite(data);
            pane.pending.extend_from_slice(data);
        } else {
            tracing::warn!(
                "No scrollback buffer for pane {} (data lost: {} bytes)",
                pane_uuid,
                data.len()
            );
        }
    }

    pub fn get_history(&self, pane_uuid: &str) -> Vec<u8> {
        if let Some(pane) = self.panes.get(pane_uuid) {
            let (left, right) = pane.buffer.as_slices();
            let mut history = Vec::with_capacity(left.len() + right.len());
            history.extend_from_slice(left);
            history.extend_from_slice(right);
            history
        } else {
            Vec::new()
        }
    }

    pub fn take_pending(&mut self, pane_uuid: &str) -> Option<Vec<u8>> {
        let pane = self.panes.get_mut(pane_uuid)?;
        if pane.pending.is_empty() {
            return None;
        }
        Some(std::mem::take(&mut pane.pending))
    }

    pub fn clear(&mut self, pane_uuid: &str) {
        if let Some(pane) = self.panes.get_mut(pane_uuid) {
            pane.buffer = HeapRb::new(self.capacity);
            pane.pending.clear();
        }
    }

    pub fn remove_buffer(&mut self, pane_uuid: &str) {
        self.panes.remove(pane_uuid);
    }

    pub fn has_buffer(&self, pane_uuid: &str) -> bool {
        self.panes.contains_key(pane_uuid)
    }

    pub fn pane_ids(&self) -> impl Iterator<Item = &String> {
        self.panes.keys()
    }

    pub fn get_buffer_len(&self, pane_uuid: &str) -> usize {
        self.panes.get(pane_uuid).map_or(0, |p| p.buffer.occupied_len())
    }

    pub fn get_dirty_panes(&self) -> Vec<String> {
        self.panes
            .iter()
            .filter(|(_, p)| !p.pending.is_empty())
            .map(|(uuid, _)| uuid.clone())
            .collect()
    }
}

impl Default for ScrollbackManager {
    fn default() -> Self {
        Self::new()
    }
}
