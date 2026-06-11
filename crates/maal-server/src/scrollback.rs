use std::collections::HashMap;

const DEFAULT_CAPACITY: usize = 10 * 1024 * 1024; // 10MB per pane

pub struct ScrollbackManager {
    buffers: HashMap<String, Vec<u8>>,
    cwds: HashMap<String, String>,
    capacity: usize,
}

impl ScrollbackManager {
    pub fn new() -> Self {
        Self {
            buffers: HashMap::new(),
            cwds: HashMap::new(),
            capacity: DEFAULT_CAPACITY,
        }
    }

    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            buffers: HashMap::new(),
            cwds: HashMap::new(),
            capacity,
        }
    }

    pub fn set_cwd(&mut self, pane_uuid: &str, cwd: &str) {
        self.cwds.insert(pane_uuid.to_string(), cwd.to_string());
    }

    pub fn get_cwd(&self, pane_uuid: &str) -> Option<String> {
        self.cwds.get(pane_uuid).cloned()
    }

    pub fn create_buffer(&mut self, pane_uuid: &str) {
        if !self.buffers.contains_key(pane_uuid) {
            tracing::debug!("Creating scrollback buffer for pane {}", pane_uuid);
            self.buffers
                .insert(pane_uuid.to_string(), Vec::with_capacity(4096));
        }
    }

    pub fn write_output(&mut self, pane_uuid: &str, data: &[u8]) {
        if let Some(buf) = self.buffers.get_mut(pane_uuid) {
            buf.extend_from_slice(data);
            if buf.len() > self.capacity {
                let excess = buf.len() - self.capacity;
                buf.drain(..excess);
            }
        } else {
            tracing::warn!(
                "No scrollback buffer for pane {} (data lost: {} bytes)",
                pane_uuid,
                data.len()
            );
        }
    }

    pub fn drain(&mut self, pane_uuid: &str) -> Vec<u8> {
        self.buffers
            .remove(pane_uuid)
            .unwrap_or_default()
    }

    pub fn get(&self, pane_uuid: &str) -> Vec<u8> {
        self.buffers
            .get(pane_uuid)
            .cloned()
            .unwrap_or_default()
    }

    pub fn clear(&mut self, pane_uuid: &str) {
        if let Some(buf) = self.buffers.get_mut(pane_uuid) {
            buf.clear();
        }
    }

    pub fn feed(&mut self, pane_uuid: &str, data: &[u8]) {
        if let Some(buf) = self.buffers.get_mut(pane_uuid) {
            buf.extend_from_slice(data);
            if buf.len() > self.capacity {
                let excess = buf.len() - self.capacity;
                buf.drain(..excess);
            }
        } else {
            let mut buf = Vec::with_capacity(data.len());
            buf.extend_from_slice(data);
            self.buffers.insert(pane_uuid.to_string(), buf);
        }
    }

    pub fn remove_buffer(&mut self, pane_uuid: &str) {
        self.buffers.remove(pane_uuid);
    }

    pub fn has_buffer(&self, pane_uuid: &str) -> bool {
        self.buffers.contains_key(pane_uuid)
    }

    pub fn pane_uuids(&self) -> Vec<String> {
        self.buffers.keys().cloned().collect()
    }

    pub fn get_buffer_len(&self, pane_uuid: &str) -> usize {
        self.buffers.get(pane_uuid).map_or(0, |b| b.len())
    }
}

impl Default for ScrollbackManager {
    fn default() -> Self {
        Self::new()
    }
}
