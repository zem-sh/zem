use std::collections::HashMap;
use std::ffi::{c_void, CStr, CString};
use std::os::raw::c_char;
use std::sync::Arc;

use maal_common::pane_addon::{AddonDbCallbacks, PaneAddon, PaneDb};
use tokio::sync::broadcast;

use crate::TerminalPaneAddon;

/// Output callbacks stored in AddonState so the PTY reader can route output to the server.
#[derive(Clone)]
pub struct OutputCallbacks {
    pub data_fn: extern "C" fn(*mut c_void, i32, *const u8, i32) -> i32,
    pub exit_fn: extern "C" fn(*mut c_void, i32, i32) -> i32,
    pub ptr: *mut c_void,
}

// Safety: The ptr is only used from the PTY reader which runs on our persistent runtime.
unsafe impl Send for OutputCallbacks {}
unsafe impl Sync for OutputCallbacks {}

struct AddonState {
    addon: TerminalPaneAddon,
    runtime: tokio::runtime::Runtime,
}

// Adapter to bridge C callbacks to PaneDb trait
struct FfiDbAdapter {
    callbacks: AddonDbCallbacks,
}

unsafe impl Send for FfiDbAdapter {}
unsafe impl Sync for FfiDbAdapter {}

#[async_trait::async_trait]
impl PaneDb for FfiDbAdapter {
    async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> anyhow::Result<()> {
        let c_cwd = CString::new(cwd).unwrap_or_default();
        let result = (self.callbacks.set_pane_cwd)(self.callbacks.db_ptr, pane_id, c_cwd.as_ptr());
        if result == 0 {
            Ok(())
        } else {
            Err(anyhow::anyhow!("set_pane_cwd failed"))
        }
    }

    async fn set_pane_status(&self, pane_id: i32, status: &str) -> anyhow::Result<()> {
        let c_status = CString::new(status).unwrap_or_default();
        let result =
            (self.callbacks.set_pane_status)(self.callbacks.db_ptr, pane_id, c_status.as_ptr());
        if result == 0 {
            Ok(())
        } else {
            Err(anyhow::anyhow!("set_pane_status failed"))
        }
    }

    async fn set_pane_extra_field(
        &self,
        pane_id: i32,
        key: &str,
        value: &str,
    ) -> anyhow::Result<()> {
        let c_key = CString::new(key).unwrap_or_default();
        let c_value = CString::new(value).unwrap_or_default();
        let result = (self.callbacks.set_pane_extra_field)(
            self.callbacks.db_ptr,
            pane_id,
            c_key.as_ptr(),
            c_value.as_ptr(),
        );
        if result == 0 {
            Ok(())
        } else {
            Err(anyhow::anyhow!("set_pane_extra_field failed"))
        }
    }

    async fn append_pane_data(&self, pane_id: i32, kind: &str, data: &[u8]) -> anyhow::Result<()> {
        let c_kind = CString::new(kind).unwrap_or_default();
        let result = (self.callbacks.append_pane_data)(
            self.callbacks.db_ptr,
            pane_id,
            c_kind.as_ptr(),
            data.as_ptr(),
            data.len() as i32,
        );
        if result == 0 {
            Ok(())
        } else {
            Err(anyhow::anyhow!("append_pane_data failed"))
        }
    }

    async fn load_pane_data(&self, pane_id: i32, kind: &str) -> anyhow::Result<Option<Vec<u8>>> {
        let c_kind = CString::new(kind).unwrap_or_default();
        let mut ptr: *mut u8 = std::ptr::null_mut();
        let mut len: i32 = 0;
        let result = (self.callbacks.load_pane_data)(
            self.callbacks.db_ptr,
            pane_id,
            c_kind.as_ptr(),
            &mut ptr,
            &mut len,
        );
        if result != 0 || ptr.is_null() {
            return Ok(None);
        }
        // Reconstruct via Box<[u8]> to match the into_boxed_slice allocation.
        let data = unsafe {
            let slice = std::slice::from_raw_parts_mut(ptr, len as usize);
            Box::from_raw(slice).into_vec()
        };
        Ok(Some(data))
    }

    async fn clear_pane_data(&self, pane_id: i32) -> anyhow::Result<()> {
        let result = (self.callbacks.clear_pane_data)(self.callbacks.db_ptr, pane_id);
        if result == 0 {
            Ok(())
        } else {
            Err(anyhow::anyhow!("clear_pane_data failed"))
        }
    }

    async fn get_pane_cwd(&self, pane_id: i32) -> anyhow::Result<Option<String>> {
        let mut ptr: *mut c_char = std::ptr::null_mut();
        let result = (self.callbacks.get_pane_cwd)(self.callbacks.db_ptr, pane_id, &mut ptr);
        if result != 0 || ptr.is_null() {
            return Ok(None);
        }
        let cwd = unsafe { CStr::from_ptr(ptr) }
            .to_str()
            .unwrap_or("")
            .to_string();
        // Free the CString allocated by the server side.
        unsafe { drop(CString::from_raw(ptr as *mut c_char)); }
        Ok(Some(cwd))
    }
}

#[no_mangle]
pub extern "C" fn addon_name() -> *const c_char {
    CString::new("terminal").unwrap().into_raw()
}

#[no_mangle]
pub extern "C" fn addon_kind() -> *const c_char {
    CString::new("pane").unwrap().into_raw()
}

#[no_mangle]
pub extern "C" fn addon_pane_kinds() -> *const c_char {
    let kinds = serde_json::json!(["terminal"]);
    CString::new(serde_json::to_string(&kinds).unwrap())
        .unwrap()
        .into_raw()
}

#[no_mangle]
pub extern "C" fn addon_commands() -> *const c_char {
    let cmds = serde_json::json!([
        {"name": "get-scrollback-history", "description": "Get in-memory scrollback for a pane"},
        {"name": "get-initial-data", "description": "Get persisted scrollback from DB on reattach"}
    ]);
    CString::new(serde_json::to_string(&cmds).unwrap())
        .unwrap()
        .into_raw()
}

#[no_mangle]
pub extern "C" fn addon_create(db_callbacks: *mut AddonDbCallbacks) -> *mut c_void {
    if db_callbacks.is_null() {
        return std::ptr::null_mut();
    }

    let callbacks = unsafe { &*db_callbacks };
    let db_adapter = Arc::new(FfiDbAdapter {
        callbacks: AddonDbCallbacks {
            set_pane_cwd: callbacks.set_pane_cwd,
            set_pane_status: callbacks.set_pane_status,
            set_pane_extra_field: callbacks.set_pane_extra_field,
            append_pane_data: callbacks.append_pane_data,
            load_pane_data: callbacks.load_pane_data,
            clear_pane_data: callbacks.clear_pane_data,
            get_pane_cwd: callbacks.get_pane_cwd,
            db_ptr: callbacks.db_ptr,
            output_data: callbacks.output_data,
            output_exit: callbacks.output_exit,
            output_ptr: callbacks.output_ptr,
        },
    }) as Arc<dyn PaneDb>;

    // Build output callbacks from the server-provided function pointers.
    let output_callbacks = if !callbacks.output_ptr.is_null() {
        Some(OutputCallbacks {
            data_fn: callbacks.output_data,
            exit_fn: callbacks.output_exit,
            ptr: callbacks.output_ptr,
        })
    } else {
        None
    };

    let shutdown_rx = {
        let (_shutdown_tx, shutdown_rx) = broadcast::channel(1);
        shutdown_rx
    };

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .unwrap();
    let addon = runtime.block_on(TerminalPaneAddon::new(
        db_adapter,
        shutdown_rx,
        output_callbacks.clone(),
    ));

    let state = Box::new(AddonState { addon, runtime });
    Box::into_raw(state) as *mut c_void
}

#[no_mangle]
pub extern "C" fn addon_destroy(ctx: *mut c_void) {
    if !ctx.is_null() {
        unsafe {
            drop(Box::from_raw(ctx as *mut AddonState));
        }
    }
}

#[no_mangle]
pub extern "C" fn addon_execute_command(
    ctx: *mut c_void,
    command: *const c_char,
    params: *const c_char,
    pane_id: i32,
) -> *const c_char {
    if ctx.is_null() || command.is_null() {
        return CString::new("{}").unwrap().into_raw();
    }

    let state = unsafe { &*(ctx as *const AddonState) };
    let cmd = unsafe { CStr::from_ptr(command) }.to_str().unwrap_or("");
    let params_str = if params.is_null() {
        "{}"
    } else {
        unsafe { CStr::from_ptr(params) }.to_str().unwrap_or("{}")
    };
    let params: serde_json::Value =
        serde_json::from_str(params_str).unwrap_or(serde_json::Value::Null);

    let result = state
        .runtime
        .block_on(state.addon.execute_command(cmd, params, Some(pane_id)));

    CString::new(serde_json::to_string(&result).unwrap())
        .unwrap()
        .into_raw()
}

#[no_mangle]
pub extern "C" fn addon_spawn_pane(
    ctx: *mut c_void,
    pane_id: i32,
    cwd: *const c_char,
    cols: u16,
    rows: u16,
    env_json: *const c_char,
) -> *const c_char {
    if ctx.is_null() {
        return CString::new("{}").unwrap().into_raw();
    }

    let state = unsafe { &*(ctx as *const AddonState) };
    let cwd_str = if cwd.is_null() {
        None
    } else {
        Some(unsafe { CStr::from_ptr(cwd) }.to_str().unwrap_or(""))
    };
    let env_vars: HashMap<String, String> = if env_json.is_null() {
        HashMap::new()
    } else {
        let json_str = unsafe { CStr::from_ptr(env_json) }.to_str().unwrap_or("{}");
        serde_json::from_str(json_str).unwrap_or_default()
    };

    let result = state.runtime.block_on(state.addon.spawn_pane(
        pane_id,
        cwd_str,
        cols,
        rows,
        &env_vars,
    ));

    match result {
        Ok(handle) => {
            let resp = serde_json::json!({"pane_id": handle.pane_id});
            CString::new(serde_json::to_string(&resp).unwrap())
                .unwrap()
                .into_raw()
        }
        Err(e) => {
            let resp = serde_json::json!({"error": e});
            CString::new(serde_json::to_string(&resp).unwrap())
                .unwrap()
                .into_raw()
        }
    }
}

#[no_mangle]
pub extern "C" fn addon_attach_pane(
    ctx: *mut c_void,
    session_id: i32,
    pane_id: i32,
) -> *const c_char {
    if ctx.is_null() {
        return CString::new("{}").unwrap().into_raw();
    }

    let state = unsafe { &*(ctx as *const AddonState) };
    let result = state
        .runtime
        .block_on(state.addon.attach_pane(session_id, pane_id));

    match result {
        Ok(handle) => {
            let resp = serde_json::json!({"pane_id": handle.pane_id});
            CString::new(serde_json::to_string(&resp).unwrap())
                .unwrap()
                .into_raw()
        }
        Err(e) => {
            let resp = serde_json::json!({"error": e});
            CString::new(serde_json::to_string(&resp).unwrap())
                .unwrap()
                .into_raw()
        }
    }
}

#[no_mangle]
pub extern "C" fn addon_kill_pane(ctx: *mut c_void, session_id: i32, pane_id: i32) {
    if ctx.is_null() {
        return;
    }
    let state = unsafe { &*(ctx as *const AddonState) };
    state
        .runtime
        .block_on(state.addon.kill_pane(session_id, pane_id));
}

#[no_mangle]
pub extern "C" fn addon_resize_pane(
    ctx: *mut c_void,
    session_id: i32,
    pane_id: i32,
    cols: u16,
    rows: u16,
    width_px: u16,
    height_px: u16,
) {
    if ctx.is_null() {
        return;
    }
    let state = unsafe { &*(ctx as *const AddonState) };
    let _ = state.runtime.block_on(state.addon.resize_pane(
        session_id,
        pane_id,
        cols,
        rows,
        width_px,
        height_px,
    ));
}

#[no_mangle]
pub extern "C" fn addon_write_input(
    ctx: *mut c_void,
    pane_id: i32,
    data: *const u8,
    len: i32,
) -> *const c_char {
    if ctx.is_null() || data.is_null() {
        return CString::new("ok").unwrap().into_raw();
    }

    let state = unsafe { &*(ctx as *const AddonState) };
    let data = unsafe { std::slice::from_raw_parts(data, len as usize) };
    let result = state
        .runtime
        .block_on(state.addon.write_input(pane_id, data));

    match result {
        Ok(()) => CString::new("ok").unwrap().into_raw(),
        Err(e) => CString::new(e).unwrap().into_raw(),
    }
}

#[no_mangle]
pub extern "C" fn addon_has_pane(ctx: *mut c_void, session_id: i32, pane_id: i32) -> i32 {
    if ctx.is_null() {
        return 0;
    }
    let state = unsafe { &*(ctx as *const AddonState) };
    if state
        .runtime
        .block_on(state.addon.has_pane(session_id, pane_id))
    {
        1
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn addon_detach_pane(ctx: *mut c_void, session_id: i32, pane_id: i32) {
    if ctx.is_null() {
        return;
    }
    let state = unsafe { &*(ctx as *const AddonState) };
    state
        .runtime
        .block_on(state.addon.detach_pane(session_id, pane_id));
}
