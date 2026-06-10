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
}

#[no_mangle]
pub extern "C" fn alloc(size: i32) -> i32 {
    let layout = Layout::from_size_align(size as usize, 16).unwrap();
    unsafe { ALLOC.alloc(layout) as i32 }
}

#[no_mangle]
pub extern "C" fn execute(_input_ptr: i32, _input_len: i32) -> i32 {
    let out_size = 1024;
    let out_ptr = alloc(out_size);
    let out_slice = unsafe { core::slice::from_raw_parts_mut(out_ptr as *mut u8, out_size as usize) };
    let mut w = Writer::new(out_slice.as_mut_ptr());

    w.write_str(r#"{"success":true,"data":{"server_time":true},"error":null}"#);

    out_ptr
}
