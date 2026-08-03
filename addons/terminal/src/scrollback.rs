pub struct ScrollbackBuffer {
    data: Vec<u8>,
    max_capacity: usize,
}

impl ScrollbackBuffer {
    pub fn new(capacity: usize) -> Self {
        Self {
            data: Vec::with_capacity(capacity),
            max_capacity: capacity,
        }
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.data.extend_from_slice(bytes);
        if self.data.len() > self.max_capacity {
            let excess = self.data.len() - self.max_capacity;
            self.data.drain(..excess);
        }
    }

    pub fn get_all(&self) -> Vec<u8> {
        self.data.clone()
    }
}
