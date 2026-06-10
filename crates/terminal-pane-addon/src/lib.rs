#![no_std]

use core::alloc::{GlobalAlloc, Layout};

// ── Panic handler (required for no_std) ────────────────────────────────────

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

// ── Bump Allocator ─────────────────────────────────────────────────────────

struct BumpAllocator;

static mut NEXT_PTR: u32 = 65536; // Start after first 64KB page

unsafe impl GlobalAlloc for BumpAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let ptr = NEXT_PTR;
        let aligned = (ptr + layout.align() as u32 - 1) & !(layout.align() as u32 - 1);
        NEXT_PTR = aligned + layout.size() as u32;
        aligned as *mut u8
    }

    unsafe fn dealloc(&self, _ptr: *mut u8, _layout: Layout) {}
}

#[global_allocator]
static ALLOC: BumpAllocator = BumpAllocator;

// ── Writer ─────────────────────────────────────────────────────────────────

struct Writer {
    ptr: *mut u8,
    pos: u32,
}

impl Writer {
    fn new(ptr: *mut u8) -> Self {
        Self { ptr, pos: 0 }
    }

    fn write_byte(&mut self, b: u8) {
        unsafe {
            *self.ptr.add(self.pos as usize) = b;
        }
        self.pos += 1;
    }

    fn write_str(&mut self, s: &str) {
        for &b in s.as_bytes() {
            self.write_byte(b);
        }
    }

    fn write_json_string(&mut self, s: &str) {
        self.write_byte(b'"');
        for &b in s.as_bytes() {
            match b {
                b'"' => self.write_str("\\\""),
                b'\\' => self.write_str("\\\\"),
                b'\n' => self.write_str("\\n"),
                b'\r' => self.write_str("\\r"),
                b'\t' => self.write_str("\\t"),
                _ => self.write_byte(b),
            }
        }
        self.write_byte(b'"');
    }
}

// ── Minimal JSON value extraction ──────────────────────────────────────────

fn json_find_value<'a>(data: &'a [u8], key: &str) -> Option<&'a [u8]> {
    let key_bytes = key.as_bytes();
    let mut i = 0;
    // skip leading { or [
    while i < data.len() && matches!(data[i], b'{' | b'[' | b' ' | b'\t' | b'\n' | b'\r') {
        i += 1;
    }
    while i < data.len() {
        // skip whitespace
        while i < data.len() && matches!(data[i], b' ' | b'\t' | b'\n' | b'\r') {
            i += 1;
        }
        if i >= data.len() || data[i] != b'"' {
            break;
        }
        i += 1; // skip opening quote
        let key_start = i;
        while i < data.len() && data[i] != b'"' {
            if data[i] == b'\\' { i += 1; }
            i += 1;
        }
        let key_end = i;
        if i < data.len() { i += 1; } // skip closing quote

        if &data[key_start..key_end] == key_bytes {
            // skip colon and whitespace
            while i < data.len() && matches!(data[i], b':' | b' ' | b'\t' | b'\n' | b'\r') {
                i += 1;
            }
            // read value
            if i >= data.len() {
                return None;
            }
            match data[i] {
                b'"' => {
                    i += 1;
                    let val_start = i;
                    while i < data.len() && data[i] != b'"' {
                        if data[i] == b'\\' { i += 1; }
                        i += 1;
                    }
                    let val_end = i;
                    return Some(&data[val_start..val_end]);
                }
                b'{' | b'[' => {
                    let open = data[i];
                    let close = if open == b'{' { b'}' } else { b']' };
                    let start = i;
                    let mut depth = 1i32;
                    i += 1;
                    while i < data.len() && depth > 0 {
                        if data[i] == open { depth += 1; }
                        if data[i] == close { depth -= 1; }
                        if data[i] == b'"' {
                            i += 1;
                            while i < data.len() && data[i] != b'"' {
                                if data[i] == b'\\' { i += 1; }
                                i += 1;
                            }
                        }
                        i += 1;
                    }
                    return Some(&data[start..i]);
                }
                _ => {
                    let start = i;
                    while i < data.len() && !matches!(data[i], b',' | b'}' | b']') {
                        i += 1;
                    }
                    return Some(&data[start..i]);
                }
            }
        } else {
            // skip value
            while i < data.len() && data[i] != b',' { i += 1; }
            if i < data.len() { i += 1; } // skip comma
        }
    }
    None
}

fn json_str<'a>(data: &'a [u8], key: &str) -> Option<&'a str> {
    json_find_value(data, key).and_then(|v| {
        if v.len() >= 2 && v[0] == b'"' && v[v.len() - 1] == b'"' {
            core::str::from_utf8(&v[1..v.len() - 1]).ok()
        } else {
            core::str::from_utf8(v).ok()
        }
    })
}

// ── Simple Session Store ───────────────────────────────────────────────────
// Stores active session IDs per pane UUID using a simple static array

const MAX_SESSIONS: usize = 64;

#[derive(Copy, Clone)]
struct SessionEntry {
    pane_uuid: [u8; 32],
    pane_uuid_len: u8,
    session_id: [u8; 32],
    session_id_len: u8,
    cols: u16,
    rows: u16,
    active: bool,
}

static mut SESSIONS: [SessionEntry; MAX_SESSIONS] = [SessionEntry {
    pane_uuid: [0; 32],
    pane_uuid_len: 0,
    session_id: [0; 32],
    session_id_len: 0,
    cols: 0,
    rows: 0,
    active: false,
}; MAX_SESSIONS];

unsafe fn find_session(pane_uuid: &str) -> Option<&'static mut SessionEntry> {
    let bytes = pane_uuid.as_bytes();
    let len = bytes.len().min(32) as u8;
    for entry in SESSIONS.iter_mut() {
        if entry.active && entry.pane_uuid_len == len && entry.pane_uuid[..len as usize] == bytes[..len as usize] {
            return Some(entry);
        }
    }
    None
}

unsafe fn create_session(pane_uuid: &str, session_id: &str, cols: u16, rows: u16) -> Option<&'static mut SessionEntry> {
    // Find existing or empty slot
    let mut slot = None;
    for entry in SESSIONS.iter_mut() {
        if !entry.active {
            slot = Some(entry);
            break;
        }
    }
    let entry = slot?;
    
    let pb = pane_uuid.as_bytes();
    let sb = session_id.as_bytes();
    let plen = pb.len().min(32);
    let slen = sb.len().min(32);
    
    entry.pane_uuid[..plen].copy_from_slice(&pb[..plen]);
    entry.pane_uuid_len = plen as u8;
    entry.session_id[..slen].copy_from_slice(&sb[..slen]);
    entry.session_id_len = slen as u8;
    entry.cols = cols;
    entry.rows = rows;
    entry.active = true;
    
    Some(entry)
}

// ── Exported Functions ─────────────────────────────────────────────────────

#[no_mangle]
pub extern "C" fn alloc(size: i32) -> i32 {
    let layout = Layout::from_size_align(size as usize, 16).unwrap();
    unsafe { ALLOC.alloc(layout) as i32 }
}

#[no_mangle]
pub extern "C" fn execute(input_ptr: i32, input_len: i32) -> i32 {
    let input = unsafe {
        core::slice::from_raw_parts(input_ptr as *const u8, input_len as usize)
    };

    let out_size = 8192;
    let out_ptr = alloc(out_size);
    let out_slice = unsafe { core::slice::from_raw_parts_mut(out_ptr as *mut u8, out_size as usize) };
    let mut w = Writer::new(out_slice.as_mut_ptr());

    let command = json_str(input, "command");

    match command {
        Some("spawn") => {
            let pane_uuid = json_str(input, "uuid").unwrap_or("unknown");
            let cwd = json_str(input, "cwd").unwrap_or(".");
            let shell = json_str(input, "shell").unwrap_or("sh");
            let cols = json_str(input, "cols").unwrap_or("80").parse::<u16>().unwrap_or(80);
            let rows = json_str(input, "rows").unwrap_or("24").parse::<u16>().unwrap_or(24);
            
            // Generate a simple session ID from pane UUID
            let session_id = pane_uuid;
            
            // Store session
            unsafe {
                create_session(pane_uuid, session_id, cols, rows);
            }

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"spawn","#);
            w.write_str(r#""pane_uuid":"#);  w.write_json_string(pane_uuid);
            w.write_str(r#","session_id":"#); w.write_json_string(session_id);
            w.write_str(r#","cwd":"#); w.write_json_string(cwd);
            w.write_str(r#","shell":"#); w.write_json_string(shell);
            w.write_str(r#","cols":#); w.write_str_str(&cols.to_string());
            w.write_str(r#","rows":#); w.write_str_str(&rows.to_string());
            w.write_str(r#"},"error":null}"#);
        }
        Some("list_sessions") => {
            w.write_str(r#"{"success":true,"data":{"sessions":[]},"error":null}"#);
        }
        Some("resize") => {
            let pane_uuid = json_str(input, "uuid").unwrap_or("unknown");
            let cols = json_str(input, "cols").unwrap_or("80").parse::<u16>().unwrap_or(80);
            let rows = json_str(input, "rows").unwrap_or("24").parse::<u16>().unwrap_or(24);
            
            // Update session
            unsafe {
                if let Some(entry) = find_session(pane_uuid) {
                    entry.cols = cols;
                    entry.rows = rows;
                }
            }

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""cols":#); w.write_str_str(&cols.to_string());
            w.write_str(r#","rows":#); w.write_str_str(&rows.to_string());
            w.write_str(r#"},"error":null}"#);
        }
        Some("kill") => {
            let pane_uuid = json_str(input, "uuid").unwrap_or("unknown");
            let force = json_str(input, "force").unwrap_or("false");
            
            // Mark session as inactive
            unsafe {
                if let Some(entry) = find_session(pane_uuid) {
                    entry.active = false;
                }
            }

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""killed":true,"force":#); w.write_str(force);
            w.write_str(r#"},"error":null}"#);
        }
        Some("status") => {
            let pane_uuid = json_str(input, "uuid").unwrap_or("unknown");
            
            let (cols, rows, active) = unsafe {
                if let Some(entry) = find_session(pane_uuid) {
                    (entry.cols, entry.rows, entry.active)
                } else {
                    (0, 0, false)
                }
            };

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""pane":"#); w.write_json_string(pane_uuid);
            w.write_str(r#","status":"#); w.write_str(if active { r#""active""# } else { r#""idle""# });
            w.write_str(r#","cols":#); w.write_str_str(&cols.to_string());
            w.write_str(r#","rows":#); w.write_str_str(&rows.to_string());
            w.write_str(r#"},"error":null}"#);
        }
        Some(cmd) => {
            w.write_str(r#"{"success":false,"data":null,"error":"unknown command: "#);
            w.write_str(cmd);
            w.write_str(r#""}"#);
        }
        None => {
            w.write_str(r#"{"success":false,"data":null,"error":"missing 'command' field"}"#);
        }
    }

    out_ptr
}

// Helper to write &str
impl Writer {
    fn write_str_str(&mut self, s: &str) {
        self.write_str(s);
    }
}
