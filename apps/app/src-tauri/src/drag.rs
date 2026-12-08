//! Window dragging.
//!
//! On macOS 27 AppKit's `performWindowDragWithEvent:` — the only mechanism tao
//! uses for `start_dragging`, which backs `data-tauri-drag-region` — silently
//! fails: the window logs "Window move completed without beginning" and never
//! moves. The page reports presses on drag regions through the `capture_drag`
//! command, and a local `NSEvent` monitor then moves the window with
//! `setFrameOrigin` until the mouse is released. On other platforms
//! `capture_drag` falls back to tao's `start_dragging`.

/// Called by the page on left presses that land on a drag region. Must arrive
/// while the button is still down for the drag to be armed.
#[tauri::command]
pub fn capture_drag(app: tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    imp::capture_drag(&app);
    #[cfg(not(target_os = "macos"))]
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.start_dragging();
    }
}

/// Install the native mouse monitor. Call once from setup.
pub fn install(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    imp::install(app);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

#[cfg(target_os = "macos")]
mod imp {
    use std::cell::RefCell;
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSEvent, NSEventMask, NSWindow};
    use objc2_foundation::{NSPoint, NSInteger};
    use tauri::Manager;

    #[derive(Clone)]
    struct Armed {
        window_number: NSInteger,
        start_mouse: NSPoint,
        start_origin: NSPoint,
    }

    #[derive(Default)]
    struct State {
        /// A left press that has not been released yet, by window number.
        press: Option<NSInteger>,
        /// The drag armed by `capture_drag` while a press is live.
        armed: Option<Armed>,
    }

    // The NSEvent monitor and sync Tauri commands both run on the main thread,
    // so the state never leaves it.
    thread_local! {
        static STATE: RefCell<State> = RefCell::new(State::default());
    }

    pub fn install(_app: &tauri::AppHandle) {
        let mask = NSEventMask::LeftMouseDown
            | NSEventMask::LeftMouseUp
            | NSEventMask::LeftMouseDragged;
        let handler = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            handle_event(unsafe { event.as_ref() });
            event.as_ptr()
        });
        // The monitor lives for the whole process; leaking the token keeps it
        // registered without needing cleanup.
        let monitor = unsafe {
            NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &handler)
        };
        std::mem::forget(monitor);
    }

    fn handle_event(event: &NSEvent) {
        match event.r#type() {
            objc2_app_kit::NSEventType::LeftMouseDown => {
                STATE.with_borrow_mut(|s| s.press = Some(event.windowNumber()));
            }
            objc2_app_kit::NSEventType::LeftMouseUp => {
                STATE.with_borrow_mut(|s| {
                    s.press = None;
                    s.armed = None;
                });
            }
            objc2_app_kit::NSEventType::LeftMouseDragged => {
                let Some(armed) = STATE.with_borrow(|s| s.armed.clone()) else {
                    return;
                };
                if event.windowNumber() != armed.window_number {
                    return;
                }
                let Some(mtm) = MainThreadMarker::new() else {
                    return;
                };
                let Some(window) = event.window(mtm) else {
                    return;
                };
                let mouse = NSEvent::mouseLocation();
                window.setFrameOrigin(NSPoint::new(
                    armed.start_origin.x + (mouse.x - armed.start_mouse.x),
                    armed.start_origin.y + (mouse.y - armed.start_mouse.y),
                ));
            }
            _ => {}
        }
    }

    pub fn capture_drag(app: &tauri::AppHandle) {
        // Without a live press the invoke arrived after mouse-up; arming then
        // would let a later unrelated drag move the window.
        let live_press = STATE.with_borrow(|s| s.press.is_some());
        if !live_press {
            return;
        }

        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let Ok(raw) = window.ns_window() else {
            return;
        };
        let ns_window = unsafe { &*raw.cast::<NSWindow>() };
        let frame = ns_window.frame();
        STATE.with_borrow_mut(|s| {
            s.armed = Some(Armed {
                window_number: ns_window.windowNumber(),
                start_mouse: NSEvent::mouseLocation(),
                start_origin: frame.origin,
            });
        });
    }
}
