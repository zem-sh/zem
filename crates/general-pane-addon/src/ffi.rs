use std::ffi::{c_void, CStr, CString};
use std::os::raw::c_char;

use maal_common::pane_addon::{AddonDbCallbacks, PaneAddon};

use crate::GeneralAddon;

struct AddonState {
    addon: GeneralAddon,
}

#[no_mangle]
pub extern "C" fn addon_name() -> *const c_char {
    CString::new("general").unwrap().into_raw()
}

#[no_mangle]
pub extern "C" fn addon_kind() -> *const c_char {
    CString::new("pane").unwrap().into_raw()
}

#[no_mangle]
pub extern "C" fn addon_pane_kinds() -> *const c_char {
    let kinds = serde_json::json!(["general", "empty"]);
    CString::new(serde_json::to_string(&kinds).unwrap())
        .unwrap()
        .into_raw()
}

#[no_mangle]
pub extern "C" fn addon_commands() -> *const c_char {
    let cmds = serde_json::json!([
        {"name": "server_time", "description": "Get server time"},
        {"name": "status", "description": "Get pane status"},
        {"name": "info", "description": "Get pane info"},
        {"name": "clear", "description": "Clear pane"}
    ]);
    CString::new(serde_json::to_string(&cmds).unwrap())
        .unwrap()
        .into_raw()
}

#[no_mangle]
pub extern "C" fn addon_create(_db_callbacks: *mut AddonDbCallbacks) -> *mut c_void {
    let state = Box::new(AddonState {
        addon: GeneralAddon::new(),
    });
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

    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = rt.block_on(state.addon.execute_command(cmd, params, Some(pane_id)));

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
    let env_vars: std::collections::HashMap<String, String> = if env_json.is_null() {
        std::collections::HashMap::new()
    } else {
        let json_str = unsafe { CStr::from_ptr(env_json) }.to_str().unwrap_or("{}");
        serde_json::from_str(json_str).unwrap_or_default()
    };

    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = rt.block_on(state.addon.spawn_pane(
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
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = rt.block_on(state.addon.attach_pane(session_id, pane_id));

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
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(state.addon.kill_pane(session_id, pane_id));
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
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let _ = rt.block_on(state.addon.resize_pane(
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
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = rt.block_on(state.addon.write_input(pane_id, data));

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
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    if rt.block_on(state.addon.has_pane(session_id, pane_id)) {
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
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(state.addon.detach_pane(session_id, pane_id));
}
