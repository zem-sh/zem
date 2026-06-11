use std::collections::HashMap;

const DEFAULT_CAPACITY: usize = 10 * 1024 * 1024; // 10MB per pane

pub struct ScrollbackManager {
    buffers: HashMap<String, Vec<u8>>,
    capacity: usize,
}

impl ScrollbackManager {
    pub fn new() -> Self {
        Self {
            buffers: HashMap::new(),
            capacity: DEFAULT_CAPACITY,
        }
    }

    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            buffers: HashMap::new(),
            capacity,
        }
    }

    pub fn create_buffer(&mut self, pane_uuid: &str) {
        if !self.buffers.contains_key(pane_uuid) {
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
        }
    }

    pub fn drain(&mut self, pane_uuid: &str) -> Vec<u8> {
        self.buffers.remove(pane_uuid).unwrap_or_default()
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
}

impl Default for ScrollbackManager {
    fn default() -> Self {
        Self::new()
    }
}
