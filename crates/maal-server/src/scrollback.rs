use std::collections::HashMap;
use ringbuf::{HeapRb, traits::{RingBuffer, Consumer, Observer}};

const DEFAULT_CAPACITY: usize = 10 * 1024 * 1024; // 10MB per pane

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

struct Pane {
    buffer: HeapRb<u8>,
    pending: Vec<u8>,
    cwd: Option<String>,
    status: Option<String>,
    last_command: Option<String>,
    running_process: Option<String>,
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
            status: None,
            last_command: None,
            running_process: None,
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

    /// Returns (cwd, status, last_command, running_process).
    /// running_process: Some("name") to set, Some("") to clear, None for no change.
    pub fn write_output(&mut self, pane_uuid: &str, data: &[u8]) -> (Option<String>, Option<String>, Option<String>, Option<String>) {
        let cwd = self.detect_osc7_cwd(data);
        let status = self.detect_osc1337_status(data);
        let last_command = self.detect_osc1337_cmd_text(data);
        let running_process = if last_command.is_some() {
            // Extract process name (first word of command)
            last_command.as_ref().map(|cmd| {
                cmd.split_whitespace()
                    .next()
                    .unwrap_or("")
                    .to_string()
            })
        } else if status.as_deref() == Some("idle") || status.as_deref() == Some("error") {
            // Command ended — clear running process
            Some(String::new())
        } else {
            None
        };

        if let Some(pane) = self.panes.get_mut(pane_uuid) {
            pane.buffer.push_slice_overwrite(data);
            pane.pending.extend_from_slice(data);
            if let Some(ref c) = cwd {
                pane.cwd = Some(c.clone());
            }
            if let Some(ref s) = status {
                pane.status = Some(s.clone());
            }
            if let Some(ref cmd) = last_command {
                pane.last_command = Some(cmd.clone());
            }
            if let Some(ref rp) = running_process {
                pane.running_process = if rp.is_empty() { None } else { Some(rp.clone()) };
            }
        } else {
            tracing::warn!(
                "No scrollback buffer for pane {} (data lost: {} bytes)",
                pane_uuid,
                data.len()
            );
        }
        (cwd, status, last_command, running_process)
    }

    /// Scan bytes for OSC 7 PWD escape sequence: ESC ] 7 ; file://host/path (ST|BEL)
    fn detect_osc7_cwd(&self, data: &[u8]) -> Option<String> {
        // Look for ESC ] 7 ; file://... pattern
        let seq = b"\x1b]7;file://";
        let mut i = 0;
        while i + seq.len() <= data.len() {
            if &data[i..i + seq.len()] == seq {
                // Found the prefix, now extract until ST (ESC \) or BEL (\x07)
                let start = i + seq.len();
                let mut end = start;
                while end < data.len() {
                    match data[end] {
                        0x07 => {
                            // BEL terminator
                            let path = std::str::from_utf8(&data[start..end]).ok()?;
                            return Some(path.to_string());
                        }
                        0x1b => {
                            // ESC — check if next is \ (ST)
                            if end + 1 < data.len() && data[end + 1] == b'\\' {
                                let path = std::str::from_utf8(&data[start..end]).ok()?;
                                return Some(path.to_string());
                            }
                            end += 1;
                        }
                        _ => end += 1,
                    }
                }
            }
            i += 1;
        }
        None
    }

    /// Scan bytes for OSC 1337 command status sequences.
    ///   CmdStart       -> "running"
    ///   CmdEnd;exit=N  -> "idle" if N==0, "error" if N>0
    fn detect_osc1337_status(&self, data: &[u8]) -> Option<String> {
        let start_seq = b"\x1b]1337;CmdStart";
        let end_seq = b"\x1b]1337;CmdEnd;exit=";

        // Check for CmdStart
        if let Some(pos) = find_subsequence(data, start_seq) {
            // Verify it ends with BEL or ST
            let after = pos + start_seq.len();
            if after < data.len() && (data[after] == 0x07 || data[after] == 0x1b) {
                return Some("running".to_string());
            }
        }

        // Check for CmdEnd;exit=N
        if let Some(pos) = find_subsequence(data, end_seq) {
            let start = pos + end_seq.len();
            let mut end = start;
            while end < data.len() {
                match data[end] {
                    0x07 | 0x1b => break,
                    _ => end += 1,
                }
            }
            if end > start {
                if let Ok(code) = std::str::from_utf8(&data[start..end]) {
                    if let Ok(exit_code) = code.trim().parse::<i32>() {
                        return Some(if exit_code == 0 {
                            "idle".to_string()
                        } else {
                            "error".to_string()
                        });
                    }
                }
            }
        }

        None
    }

    /// Scan bytes for OSC 1337 CmdText sequence: ESC ] 1337 ; CmdText ; <command> (ST|BEL)
    fn detect_osc1337_cmd_text(&self, data: &[u8]) -> Option<String> {
        let prefix = b"\x1b]1337;CmdText;";
        if let Some(pos) = find_subsequence(data, prefix) {
            let start = pos + prefix.len();
            let mut end = start;
            while end < data.len() {
                match data[end] {
                    0x07 => {
                        let cmd = std::str::from_utf8(&data[start..end]).ok()?;
                        return Some(cmd.to_string());
                    }
                    0x1b => {
                        if end + 1 < data.len() && data[end + 1] == b'\\' {
                            let cmd = std::str::from_utf8(&data[start..end]).ok()?;
                            return Some(cmd.to_string());
                        }
                        end += 1;
                    }
                    _ => end += 1,
                }
            }
        }
        None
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
