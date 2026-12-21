//! A real webview over a browser pane, for a page the pane's proxy cannot serve.
//!
//! The browser pane loads its pages through the addon's proxy, which fetches on
//! the server and re-serves from loopback. That is what lets a pane reach a
//! network this machine cannot, but it also means the page's origin is never the
//! site's own — and a site that wants to verify the browser (a captcha wall, a
//! bot check) answers with a challenge instead of the page. Nothing inside the
//! iframe can fix that, so the pane asks for a real webview laid over its frame:
//! the site's own origin, its own TLS, its own cookies.
//!
//! The webview is a child of the main window, positioned wherever the pane's
//! frame is, and the pane keeps it there as the layout moves.
//!
//! It keeps the pane's reach, too: the webview is pointed at a loopback proxy
//! ([`tunnel_proxy`]) whose `CONNECT` tunnels the addon dials from the server,
//! so the traffic still leaves from the network the pane's content lives on
//! while the handshake that carries it stays the webview's own.

use serde::Deserialize;
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl};

use crate::host;

/// Where the pane's frame is, in the app window's CSS pixels.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// One webview per pane, so a second open replaces the first rather than
/// stacking a second view over the pane.
fn label_for(pane_id: u64) -> String {
    format!("pane-native-{pane_id}")
}

/// The webview's own browsing data: cookies, storage, cache, and — because a
/// proxy is set on the data store and not on the webview — the proxy itself.
/// Without one of these the pane would share the app's store, and the app's own
/// traffic would go through the pane's proxy.
fn profile_for(pane_id: u64) -> [u8; 16] {
    let mut identifier = [0u8; 16];
    identifier[..8].copy_from_slice(&pane_id.to_be_bytes());
    identifier[8..].copy_from_slice(b"zem-pane-native");
    identifier
}

fn main_window(app: &AppHandle) -> Result<tauri::Window, String> {
    app.get_window("main")
        .ok_or_else(|| "the main window is not open".to_string())
}

/// The pane id the host knows a pane by. The pane's own id is what the client
/// counts in, and the host's is a smaller number it was given.
fn host_pane_id(pane_id: u64) -> Result<i32, String> {
    i32::try_from(pane_id).map_err(|_| format!("no pane has the id {pane_id}"))
}

/// Refuse a URL a native webview must never load.
///
/// A child webview is matched to the app's capability by the window it sits in,
/// so a page it loads on the app's own loopback origin would be handed every
/// command the main window can call — reading files, the clipboard, deleting
/// entries. The pane's proxy serves the whole web from loopback, so a native
/// webview pointed at one would hand that to whatever site the pane had open.
/// Only real sites, and only over https, are let through; a local page is
/// something the pane's proxy already serves perfectly well.
fn refuses(url: &tauri::Url) -> Result<(), String> {
    if url.scheme() != "https" {
        return Err(format!(
            "a native webview only opens https pages, not {}",
            url.scheme()
        ));
    }

    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    // An IPv6 host arrives bracketed (`[::1]`), which is not an address as
    // written.
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let loopback = host == "localhost"
        || host.ends_with(".localhost")
        || host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|address| address.is_loopback() || address.is_unspecified());
    if loopback {
        return Err(format!("a native webview does not open {host}"));
    }

    Ok(())
}

#[tauri::command]
pub async fn browser_open_native(
    app: AppHandle,
    pane_id: u64,
    url: String,
    rect: Rect,
) -> Result<(), String> {
    let target: tauri::Url = url.parse().map_err(|_| format!("not a URL: {url}"))?;
    refuses(&target)?;

    let state = host::state().ok_or_else(|| "the host is not running".to_string())?;
    // The page is loaded for real, and its traffic goes out from the machine
    // the pane's content lives on: the addon dials, this only carries.
    let port =
        zem_web::tunnel_proxy::ensure(&state.origins, pane_id, host_pane_id(pane_id)?).await?;
    let proxy: tauri::Url = format!("http://127.0.0.1:{port}")
        .parse()
        .map_err(|_| "the pane's proxy has no address".to_string())?;

    let window = main_window(&app)?;
    let label = label_for(pane_id);
    if let Some(open) = app.get_webview(&label) {
        let _ = open.close();
    }

    window
        .add_child(
            WebviewBuilder::new(label, WebviewUrl::External(target))
                .profile_identifier(profile_for(pane_id))
                .proxy_url(proxy),
            LogicalPosition::new(rect.x, rect.y),
            LogicalSize::new(rect.width, rect.height),
        )
        .map_err(|error| {
            // Nothing is going to use the proxy now, so it does not stay up for
            // whatever else on this machine might find it.
            zem_web::tunnel_proxy::stop(pane_id);
            format!("cannot open a native webview: {error}")
        })?;
    Ok(())
}

#[tauri::command]
pub fn browser_move_native(app: AppHandle, pane_id: u64, rect: Rect) -> Result<(), String> {
    let Some(webview) = app.get_webview(&label_for(pane_id)) else {
        return Ok(());
    };
    webview
        .set_position(LogicalPosition::new(rect.x, rect.y))
        .map_err(|error| format!("cannot move the native webview: {error}"))?;
    webview
        .set_size(LogicalSize::new(rect.width, rect.height))
        .map_err(|error| format!("cannot resize the native webview: {error}"))?;
    Ok(())
}

#[tauri::command]
pub fn browser_close_native(app: AppHandle, pane_id: u64) -> Result<(), String> {
    // The proxy goes with the webview: it exists for that page's traffic, and
    // nothing on this machine should be able to use it afterwards.
    zem_web::tunnel_proxy::stop(pane_id);
    let Some(webview) = app.get_webview(&label_for(pane_id)) else {
        return Ok(());
    };
    webview
        .close()
        .map_err(|error| format!("cannot close the native webview: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(raw: &str) -> tauri::Url {
        raw.parse().expect("a URL")
    }

    #[test]
    fn a_real_site_over_https_is_allowed() {
        assert!(refuses(&url("https://www.google.com/sorry/index?continue=x")).is_ok());
        assert!(refuses(&url("https://example.com/")).is_ok());
    }

    #[test]
    fn loopback_is_refused_whatever_the_scheme() {
        for raw in [
            "https://127.0.0.1:63192/sorry/index",
            "https://localhost:3000/",
            "https://[::1]:8080/",
            "https://0.0.0.0/",
        ] {
            assert!(refuses(&url(raw)).is_err(), "{raw} was allowed");
        }
    }

    #[test]
    fn anything_but_https_is_refused() {
        for raw in [
            "http://example.com/",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,<script>1</script>",
        ] {
            assert!(refuses(&url(raw)).is_err(), "{raw} was allowed");
        }
    }
}
