#![no_std]

use core::alloc::{GlobalAlloc, Layout};

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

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

struct Writer {
    ptr: *mut u8,
    pos: u32,
}

impl Writer {
    fn new(ptr: *mut u8) -> Self {
        Self { ptr, pos: 0 }
    }

    fn write_str(&mut self, s: &str) {
        for &b in s.as_bytes() {
            unsafe {
                *self.ptr.add(self.pos as usize) = b;
            }
            self.pos += 1;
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

    fn write_byte(&mut self, b: u8) {
        unsafe {
            *self.ptr.add(self.pos as usize) = b;
        }
        self.pos += 1;
    }
}

// Minimal JSON value extraction
fn json_find_value<'a>(data: &'a [u8], key: &str) -> Option<&'a [u8]> {
    let key_bytes = key.as_bytes();
    let mut i = 0;
    while i < data.len() && matches!(data[i], b'{' | b'[' | b' ' | b'\t' | b'\n' | b'\r') {
        i += 1;
    }
    while i < data.len() {
        while i < data.len() && matches!(data[i], b' ' | b'\t' | b'\n' | b'\r') {
            i += 1;
        }
        if i >= data.len() || data[i] != b'"' {
            break;
        }
        i += 1;
        let key_start = i;
        while i < data.len() && data[i] != b'"' {
            if data[i] == b'\\' { i += 1; }
            i += 1;
        }
        let key_end = i;
        if i < data.len() { i += 1; }

        if &data[key_start..key_end] == key_bytes {
            while i < data.len() && matches!(data[i], b':' | b' ' | b'\t' | b'\n' | b'\r') {
                i += 1;
            }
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
                _ => {
                    let start = i;
                    while i < data.len() && !matches!(data[i], b',' | b'}' | b']') {
                        i += 1;
                    }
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

    let out_size = 2048;
    let out_ptr = alloc(out_size);
    let out_slice = unsafe { core::slice::from_raw_parts_mut(out_ptr as *mut u8, out_size as usize) };
    let mut w = Writer::new(out_slice.as_mut_ptr());

    let command = json_str(input, "command");

    match command {
        Some("server_time") => {
            w.write_str(r#"{"success":true,"data":{"server_time":true},"error":null}"#);
        }
        Some("status") => {
            let pane = json_str(input, "uuid").unwrap_or("unknown");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""pane":"#); w.write_json_string(pane);
            w.write_str(r#","status":"idle","type":"empty"},"error":null}"#);
        }
        Some("info") => {
            let pane = json_str(input, "uuid").unwrap_or("unknown");
            let workspace = json_str(input, "workspace_uuid").unwrap_or("unknown");
            let name = json_str(input, "name").unwrap_or("Empty Pane");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""uuid":"#); w.write_json_string(pane);
            w.write_str(r#","workspace_uuid":"#); w.write_json_string(workspace);
            w.write_str(r#","name":"#); w.write_json_string(name);
            w.write_str(r#","kind":"empty","status":"idle"},"error":null}"#);
        }
        Some("clear") => {
            w.write_str(r#"{"success":true,"data":{"cleared":true},"error":null}"#);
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
