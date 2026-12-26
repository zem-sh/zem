//! Restores the mac Edit shortcuts (Cmd+C/V/X/A) in every webview of the app.
//!
//! With Tauri's `unstable` feature enabled — needed for the native browser
//! pane's child webview — Tauri creates even the window's main webview
//! through wry's child path. A child webview's `performKeyEquivalent:` returns
//! NO, so AppKit routes editing shortcuts through the Edit menu's items
//! (`copy:`, `paste:`, …). WebKit then checks whether the page already handled
//! the key with a responder-chain probe: it sends `noop:` up the chain and
//! expects it to reach a sink appended after the window. The webview's next
//! responder is tao's `TaoView`, whose `doCommandBySelector:` is a no-op, so
//! the probe is swallowed, WebKit believes the page handled the key and never
//! performs the edit. The shortcuts do nothing in the main webview, the Web
//! Inspector and the native browser pane, and synthetic copies from clipboard
//! tools (PopClip) never produce a pasteboard change.
//!
//! The fix is the workaround from <https://github.com/tauri-apps/tao/issues/1405>:
//! `TaoView` keeps its no-op when it is the window's first responder, and
//! otherwise forwards the command with `NSResponder`'s implementation so the
//! probe reaches WebKit's sink.
//!
//! This patches a private tao class at runtime; once tao forwards
//! `doCommandBySelector:` itself this module can be deleted and its call in
//! `lib.rs` removed.

#[cfg(target_os = "macos")]
pub fn install() {
    imp::install();
}

#[cfg(not(target_os = "macos"))]
pub fn install() {}

#[cfg(target_os = "macos")]
mod imp {
    use std::sync::OnceLock;

    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};

    /// `NSResponder`'s implementation of `doCommandBySelector:` (forwards to the
    /// next responder). Called from the installed thunk.
    static RESPONDER_IMP: OnceLock<Imp> = OnceLock::new();

    /// Install the forwarding override on tao's view class. Best-effort: a
    /// renamed/removed class or method simply leaves the stock behaviour.
    pub fn install() {
        let Some(tao_view) = AnyClass::get(c"TaoView") else {
            return;
        };
        let selector = Sel::register(c"doCommandBySelector:");
        let Some(own_method) = tao_view.instance_method(selector) else {
            return;
        };
        let Some(super_method) = tao_view
            .superclass()
            .and_then(|class| class.instance_method(selector))
        else {
            return;
        };
        // Never patch `NSResponder` itself if `TaoView` no longer overrides the
        // method: that would change every responder in the process.
        if std::ptr::eq(own_method, super_method) {
            return;
        }

        let _ = RESPONDER_IMP.set(super_method.implementation());
        unsafe {
            own_method.set_implementation(thunk());
        }
    }

    fn thunk() -> Imp {
        // Safe: the Objective-C runtime calls this with (self, _cmd, selector),
        // matching the signature below.
        unsafe {
            std::mem::transmute::<unsafe extern "C-unwind" fn(*mut AnyObject, Sel, Sel), Imp>(
                tao_forwarding_do_command,
            )
        }
    }

    /// Replacement for `TaoView`'s `doCommandBySelector:`.
    unsafe extern "C-unwind" fn tao_forwarding_do_command(
        this: *mut AnyObject,
        cmd: Sel,
        command: Sel,
    ) {
        let Some(this_ref) = (unsafe { this.as_mut() }) else {
            return;
        };
        // `window` is nil before the view is in a window; there is no responder
        // chain to forward to, so keep tao's no-op.
        let window: *mut AnyObject = unsafe { msg_send![this_ref, window] };
        if window.is_null() {
            return;
        }
        let first_responder: *mut AnyObject = unsafe { msg_send![window, firstResponder] };
        // tao's own view has the keyboard: keep its original no-op so plain
        // characters and key handling on `TaoView` are unchanged.
        if first_responder == this {
            return;
        }
        let Some(responder_imp) = RESPONDER_IMP.get() else {
            return;
        };
        // Safe: `RESPONDER_IMP` holds an IMP for the same selector; the comment
        // above documents the matching signature.
        let forward: unsafe extern "C-unwind" fn(*mut AnyObject, Sel, Sel) =
            unsafe { std::mem::transmute(*responder_imp) };
        unsafe { forward(this, cmd, command) };
    }
}
