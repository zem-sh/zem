#![no_std]

use core::alloc::{GlobalAlloc, Layout};

// ── Panic handler ──────────────────────────────────────────────────────────

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

// ── Bump Allocator ─────────────────────────────────────────────────────────

struct BumpAllocator;

static mut NEXT_PTR: u32 = 65536;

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
        unsafe { *self.ptr.add(self.pos as usize) = b; }
        self.pos += 1;
    }

    fn write_str(&mut self, s: &str) {
        for &b in s.as_bytes() { self.write_byte(b); }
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

// ── JSON helpers ───────────────────────────────────────────────────────────

fn json_find_value<'a>(data: &'a [u8], key: &str) -> Option<&'a [u8]> {
    let key_bytes = key.as_bytes();
    let mut i = 0;
    while i < data.len() {
        while i < data.len() && matches!(data[i], b' ' | b'\t' | b'\n' | b'\r') { i += 1; }
        if i >= data.len() || data[i] != b'"' { break; }
        i += 1;
        let key_start = i;
        while i < data.len() && data[i] != b'"' {
            if data[i] == b'\\' { i += 1; }
            i += 1;
        }
        let key_end = i;
        if i < data.len() { i += 1; }

        if &data[key_start..key_end] == key_bytes {
            while i < data.len() && matches!(data[i], b':' | b' ' | b'\t' | b'\n' | b'\r') { i += 1; }
            if i >= data.len() { return None; }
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
                    while i < data.len() && !matches!(data[i], b',' | b'}' | b']') { i += 1; }
                    return Some(&data[start..i]);
                }
            }
        } else {
            while i < data.len() && data[i] != b',' { i += 1; }
            if i < data.len() { i += 1; }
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

// ── Commands ───────────────────────────────────────────────────────────────

fn write_commands_json(w: &mut Writer) {
    w.write_str(r#"{"success":true,"data":{"commands":["#);

    w.write_str(r#"{"name":"tools","description":"List installed dev tools","parameters":{"#);
    w.write_str(r#""cwd":{"type":"string","description":"Working directory","optional":true}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"remote","description":"List available versions of a tool","parameters":{"#);
    w.write_str(r#""tool_name":{"type":"string","description":"Tool name","optional":true}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"install","description":"Install a dev tool","parameters":{"#);
    w.write_str(r#""name":{"type":"string","description":"Tool name","optional":false},"#);
    w.write_str(r#""version":{"type":"string","description":"Version to install","optional":true}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"uninstall","description":"Uninstall a dev tool","parameters":{"#);
    w.write_str(r#""name":{"type":"string","description":"Tool name","optional":false},"#);
    w.write_str(r#""version":{"type":"string","description":"Version to uninstall","optional":false}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"install_all","description":"Install all tools from config","parameters":{"#);
    w.write_str(r#""cwd":{"type":"string","description":"Working directory","optional":true}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"tasks","description":"List mise tasks","parameters":{"#);
    w.write_str(r#""cwd":{"type":"string","description":"Working directory","optional":true}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"env","description":"Show resolved environment variables","parameters":{"#);
    w.write_str(r#""cwd":{"type":"string","description":"Working directory","optional":true}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"trust","description":"Trust a mise config file","parameters":{"#);
    w.write_str(r#""path":{"type":"string","description":"Path to config file","optional":false}"#);
    w.write_str(r#"}},"#);

    w.write_str(r#"{"name":"status","description":"Check mise availability","parameters":{}}"#);

    w.write_str(r#"]},"#);
    w.write_str(r#""error":null}"#);
}

fn write_status(w: &mut Writer) {
    w.write_str(r#"{"success":true,"data":{"#);
    w.write_str(r#""available":true,"version":"workspace-addon","type":"workspace-addon"#);
    w.write_str(r#"},"error":null}"#);
}

fn write_error(w: &mut Writer, msg: &str) {
    w.write_str(r#"{"success":false,"data":null,"error":"#);
    w.write_json_string(msg);
    w.write_str(r#"}"#);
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
        Some("tools") => {
            let cwd = json_str(input, "cwd").unwrap_or(".");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"tools","#);
            w.write_str(r#""cwd":"#); w.write_json_string(cwd);
            w.write_str(r#"},"error":null}"#);
        }
        Some("remote") => {
            let tool = json_str(input, "tool_name").unwrap_or("");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"remote","#);
            w.write_str(r#""tool_name":"#); w.write_json_string(tool);
            w.write_str(r#"},"error":null}"#);
        }
        Some("install") => {
            let name = json_str(input, "name").unwrap_or("");
            let ver = json_str(input, "version").unwrap_or("latest");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"install","#);
            w.write_str(r#""name":"#); w.write_json_string(name);
            w.write_str(r#","version":"#); w.write_json_string(ver);
            w.write_str(r#"},"error":null}"#);
        }
        Some("uninstall") => {
            let name = json_str(input, "name").unwrap_or("");
            let ver = json_str(input, "version").unwrap_or("");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"uninstall","#);
            w.write_str(r#""name":"#); w.write_json_string(name);
            w.write_str(r#","version":"#); w.write_json_string(ver);
            w.write_str(r#"},"error":null}"#);
        }
        Some("install_all") => {
            let cwd = json_str(input, "cwd").unwrap_or(".");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"install_all","#);
            w.write_str(r#""cwd":"#); w.write_json_string(cwd);
            w.write_str(r#"},"error":null}"#);
        }
        Some("tasks") => {
            let cwd = json_str(input, "cwd").unwrap_or(".");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"tasks","#);
            w.write_str(r#""cwd":"#); w.write_json_string(cwd);
            w.write_str(r#"},"error":null}"#);
        }
        Some("env") => {
            let cwd = json_str(input, "cwd").unwrap_or(".");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"env","#);
            w.write_str(r#""cwd":"#); w.write_json_string(cwd);
            w.write_str(r#"},"error":null}"#);
        }
        Some("trust") => {
            let path = json_str(input, "path").unwrap_or("");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""action":"trust","#);
            w.write_str(r#""path":"#); w.write_json_string(path);
            w.write_str(r#"},"error":null}"#);
        }
        Some("status") => {
            write_status(&mut w);
        }
        Some(cmd) => {
            write_error(&mut w, cmd);
        }
        None => {
            write_error(&mut w, "missing 'command' field");
        }
    }

    out_ptr
}
