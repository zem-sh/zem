use ringbuf::{HeapRb, traits::*};
use std::collections::HashMap;

const DEFAULT_CAPACITY: usize = 10 * 1024 * 1024; // 10MB per pane

pub struct ScrollbackManager {
    buffers: HashMap<String, HeapRb<u8>>,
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
            let rb = HeapRb::<u8>::new(self.capacity);
            self.buffers.insert(pane_uuid.to_string(), rb);
        }
    }

    pub fn write_output(&mut self, pane_uuid: &str, data: &[u8]) {
        if let Some(rb) = self.buffers.get_mut(pane_uuid) {
            // Write bytes one by one, overwriting oldest if full
            for &byte in data {
                rb.push_overwrite(byte);
            }
        }
    }

    pub fn drain(&mut self, pane_uuid: &str) -> Vec<u8> {
        if let Some(rb) = self.buffers.get_mut(pane_uuid) {
            let mut result = Vec::new();
            while let Some(byte) = rb.try_pop() {
                result.push(byte);
            }
            result
        } else {
            Vec::new()
        }
    }

    pub fn feed(&mut self, pane_uuid: &str, data: &[u8]) {
        if let Some(rb) = self.buffers.get_mut(pane_uuid) {
            for &byte in data {
                rb.push_overwrite(byte);
            }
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
