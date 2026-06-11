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

// ── Host function import ───────────────────────────────────────────────────

#[link(wasm_import_module = "host")]
extern "C" {
    fn exec_command(cmd_ptr: *const u8, cmd_len: usize) -> i32;
}

/// Execute a shell command and return its output as a heap-allocated string pointer.
/// Returns a pointer to null-terminated UTF-8 string allocated with the WASM alloc function.
fn run_shell(cmd: &str) -> Option<&'static str> {
    let result_ptr = unsafe { exec_command(cmd.as_ptr(), cmd.len()) };
    if result_ptr < 0 {
        return None;
    }
    // Read the null-terminated string from the result pointer
    let mut len = 0usize;
    let ptr = result_ptr as *const u8;
    unsafe {
        while *ptr.add(len) != 0 {
            len += 1;
        }
        Some(core::str::from_utf8_unchecked(
            core::slice::from_raw_parts(ptr, len),
        ))
    }
}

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

fn write_u64(w: &mut Writer, mut val: u64) {
    if val == 0 {
        w.write_byte(b'0');
        return;
    }
    let mut buf = [0u8; 20];
    let mut i = buf.len();
    while val > 0 {
        i -= 1;
        buf[i] = b'0' + (val % 10) as u8;
        val /= 10;
    }
    w.write_str(core::str::from_utf8(&buf[i..]).unwrap_or("0"));
}

fn write_f32(w: &mut Writer, val: f32) {
    let int_part = val as u64;
    let frac_part = ((val - int_part as f32) * 100.0) as u64;
    write_u64(w, int_part);
    w.write_byte(b'.');
    if frac_part < 10 {
        w.write_byte(b'0');
    }
    write_u64(w, frac_part);
}

fn write_f64(w: &mut Writer, val: f64) {
    let int_part = val as u64;
    let frac_part = ((val - int_part as f64) * 100.0) as u64;
    write_u64(w, int_part);
    w.write_byte(b'.');
    if frac_part < 10 {
        w.write_byte(b'0');
    }
    write_u64(w, frac_part);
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
        Some("get_commands") => {
            w.write_str(r#"{"success":true,"data":{"commands":["#);
            w.write_str(r#"{"name":"cpu","description":"Get CPU usage and info"}"#);
            w.write_str(r#",{"name":"memory","description":"Get memory usage"}"#);
            w.write_str(r#",{"name":"disk","description":"Get disk usage"}"#);
            w.write_str(r#",{"name":"network","description":"Get network stats"}"#);
            w.write_str(r#",{"name":"uptime","description":"Get system uptime"}"#);
            w.write_str(r#",{"name":"load","description":"Get system load averages"}"#);
            w.write_str(r#"]},"error":null}"#);
        }
        Some("cpu") => {
            // Get real CPU stats using sysctl
            let usage = run_shell("sysctl -n machdep.cpu.brand_string")
                .unwrap_or("Unknown");
            let cores = run_shell("sysctl -n hw.ncpu")
                .unwrap_or("0");

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""model":"#);
            w.write_json_string(usage);
            w.write_str(r#","cores":"#);
            w.write_str(cores);
            w.write_str(r#"},"error":null}"#);
        }
        Some("memory") => {
            // Get real memory stats using sysctl
            let total = run_shell("sysctl -n hw.memsize")
                .unwrap_or("0");
            let page_size = run_shell("sysctl -n hw.pagesize")
                .unwrap_or("4096");
            let free = run_shell("vm_stat | awk '/Pages free/ {print $3}' | tr -d '.'")
                .unwrap_or("0");

            // Calculate used memory (total - free * page_size)
            let total_val: u64 = total.parse().unwrap_or(0);
            let page_size_val: u64 = page_size.parse().unwrap_or(4096);
            let free_val: u64 = free.parse().unwrap_or(0);
            let free_bytes = free_val * page_size_val;
            let used = total_val.saturating_sub(free_bytes);
            let usage = if total_val > 0 {
                (used as f32 / total_val as f32) * 100.0
            } else {
                0.0
            };

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""total":"#);
            w.write_str(total);
            w.write_str(r#","used":"#);
            write_u64(&mut w, used);
            w.write_str(r#","free":"#);
            write_u64(&mut w, free_bytes);
            w.write_str(r#","usage":"#);
            write_f32(&mut w, usage);
            w.write_str(r#"},"error":null}"#);
        }
        Some("disk") => {
            // Get real disk stats using df
            let df_output = run_shell("df -k / | tail -1")
                .unwrap_or("0 0 0 0 0 0");
            
            // Parse df output: Filesystem Size Used Avail Capacity Mount
            let mut fields = df_output.split_whitespace();
            let _filesystem = fields.next();
            let total_kb = fields.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let used_kb = fields.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let avail_kb = fields.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            
            let total = total_kb * 1024;
            let used = used_kb * 1024;
            let free = avail_kb * 1024;
            let usage = if total > 0 {
                (used as f32 / total as f32) * 100.0
            } else {
                0.0
            };

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""total":"#);
            write_u64(&mut w, total);
            w.write_str(r#","used":"#);
            write_u64(&mut w, used);
            w.write_str(r#","free":"#);
            write_u64(&mut w, free);
            w.write_str(r#","usage":"#);
            write_f32(&mut w, usage);
            w.write_str(r#","mount":"/""#);
            w.write_str(r#"},"error":null}"#);
        }
        Some("network") => {
            // Get real network stats using netstat
            let netstat_output = run_shell("netstat -ib | awk '/en0/ {print $7, $10}'")
                .unwrap_or("0 0");
            let mut fields = netstat_output.split_whitespace();
            let bytes_sent = fields.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let bytes_recv = fields.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""bytes_sent":"#);
            write_u64(&mut w, bytes_sent);
            w.write_str(r#","bytes_recv":"#);
            write_u64(&mut w, bytes_recv);
            w.write_str(r#"},"error":null}"#);
        }
        Some("uptime") => {
            // Get real uptime using sysctl
            let seconds = run_shell("sysctl -n kern.boottime | awk '{print $4}' | tr -d ','")
                .unwrap_or("0");
            let boot_time: u64 = seconds.parse().unwrap_or(0);
            let now = run_shell("date +%s")
                .unwrap_or("0");
            let now_val: u64 = now.parse().unwrap_or(0);
            let uptime = now_val.saturating_sub(boot_time);

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""seconds":"#);
            write_u64(&mut w, uptime);
            w.write_str(r#"},"error":null}"#);
        }
        Some("load") => {
            // Get real load averages using sysctl
            // macOS format: { 5.46 5.35 5.26 }
            let loadavg = run_shell("sysctl -n vm.loadavg")
                .unwrap_or("{ 0.0 0.0 0.0 }");
            // Strip braces and parse
            let stripped = loadavg.trim_start_matches('{').trim_end_matches('}');
            let mut parts = stripped.split_whitespace();
            let one = parts.next().unwrap_or("0.0");
            let five = parts.next().unwrap_or("0.0");
            let fifteen = parts.next().unwrap_or("0.0");

            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""one":"#);
            w.write_str(one);
            w.write_str(r#","five":"#);
            w.write_str(five);
            w.write_str(r#","fifteen":"#);
            w.write_str(fifteen);
            w.write_str(r#"},"error":null}"#);
        }
        Some("status") => {
            let pane = json_str(input, "uuid").unwrap_or("unknown");
            w.write_str(r#"{"success":true,"data":{"#);
            w.write_str(r#""pane":"#); w.write_json_string(pane);
            w.write_str(r#","status":"idle","addon":"stats"},"error":null}"#);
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
