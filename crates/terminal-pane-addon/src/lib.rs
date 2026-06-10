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
            let cwd = json_str(input, "cwd").unwrap_or(".");
            let shell = json_str(input, "shell").unwrap_or("sh");
            let cols = json_str(input, "cols").unwrap_or("80");
            let rows = json_str(input, "rows").unwrap_or("24");

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"spawn","#);
            w.write_str(r#""cwd":"#);  w.write_json_string(cwd);
            w.write_str(r#","shell":"#); w.write_json_string(shell);
            w.write_str(r#","cols":#);  w.write_str(cols);
            w.write_str(r#","rows":#);  w.write_str(rows);
            w.write_str(r#"},"error":null}"#);
        }
        Some("list_sessions") => {
            w.write_str(r#"{"success":true,"data":{"sessions":[]},"error":null}"#);
        }
        Some("resize") => {
            let cols = json_str(input, "cols").unwrap_or("80");
            let rows = json_str(input, "rows").unwrap_or("24");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""cols":#); w.write_str(cols);
            w.write_str(r#","rows":#); w.write_str(rows);
            w.write_str(r#"},"error":null}"#);
        }
        Some("kill") => {
            let force = json_str(input, "force").unwrap_or("false");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""killed":true,"force":#); w.write_str(force);
            w.write_str(r#"},"error":null}"#);
        }
        Some("status") => {
            let pane = json_str(input, "uuid").unwrap_or("unknown");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""pane":"#); w.write_json_string(pane);
            w.write_str(r#","status":"idle","sessions":0},"error":null}"#);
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
