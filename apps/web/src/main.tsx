import { bootMark, bootSpan } from './lib/boot-log'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PaneConfirmOptions } from '@zem-sh/pane'
import './index.css'

import { RootLayout } from './routes/__root'
import { AppProviders } from './components/app-providers'
import { ServerLoader } from './components/server-loader'
import { LoadingOverlay } from './components/loading-overlay'
import { initConfig } from './lib/config'
import { registerPanes } from './lib/pane-setup'
import { installPaneCssGuard } from './lib/pane-css-guard'
import { installPaneFocusTracking } from '@zem-sh/ui'
import { setupConfigSync } from './lib/config-sync'
import { registerServiceWorker } from './lib/pwa'
import { useStatusBarStore, type SelectMode, type TerminalMode } from './store/status-bar-store'
import { useLayoutStore } from './store/layout-store'
import { useDialogStore } from './store/dialog-store'
import { isTauri, initWindowDrag } from './lib/platform'
import { probeHost } from './lib/host'
import { syncConnectionsFromHost } from './store/connection-store'

// ── Boot sequence ─────────────────────────────────────────────────────────────

// Every import above has been fetched, parsed and evaluated by now, so this mark
// is what the module graph cost.
bootMark('main: module evaluated')

// 1. Wire config-dependent sync, then initialize config (which pushes persisted
//    values into the pane + app stores).
const rootElement = document.getElementById('root')!

if (!(window as any).__zemReactRoot) {
  const endScaffolding = bootSpan('main: app scaffolding')
  // Guard against pane CSS leaking into host-app global styles before any pane
  // stylesheets are injected (must run before registerPanes).
  installPaneCssGuard()

  // Remember which pane element last had focus so closing an overlay can hand
  // the caret back to it.
  installPaneFocusTracking()

  // Makes the browser build installable; a no-op inside the Tauri window.
  registerServiceWorker()

  // Route presses on `data-zem-drag-region` elements to the desktop shell's
  // own window drag (Tauri's native one is broken on macOS 27).
  initWindowDrag()

  const root = createRoot(rootElement)
    ; (window as any).__zemReactRoot = root
  endScaffolding()

  // Global bridge so panes (separate packages) can toggle select mode
  // without importing the app store directly.
  ;(window as any).__zemSetSelectMode = (paneId: number, v: SelectMode | null) => {
    if (v !== null && v !== 'NORMAL' && v !== 'VISUAL' && v !== 'VISUAL_LINE') return
    const focusedPaneId = useLayoutStore.getState().focusedPaneId
    if (v !== null && focusedPaneId !== paneId) return
    useStatusBarStore.getState().setSelectMode(paneId, v)
  }
  ;(window as any).__zemSetTerminalMode = (paneId: number, mode: TerminalMode | null) => {
    if (mode !== null && mode !== 'INSERT' && mode !== 'NORMAL' && mode !== 'VISUAL' && mode !== 'VISUAL_LINE') return
    const focusedPaneId = useLayoutStore.getState().focusedPaneId
    if (mode !== null && focusedPaneId !== paneId) return
    useStatusBarStore.getState().setTerminalMode(paneId, mode)
  }

  // Global bridge so standalone pane packages (built without a dependency on
  // the app stores) can show the custom confirm dialog instead of native
  // `confirm()`. Resolves true/false; fall back to `window.confirm` when the
  // bridge is absent (e.g. pane running in isolation).
  ;(window as any).__zemConfirmDialog = (opts: PaneConfirmOptions): Promise<boolean> => {
    return useDialogStore.getState().showConfirm(opts)
  }
  ;(window as any).__zemTextEditDialog = (opts: { title?: string; label?: string; defaultValue: string; confirmLabel?: string }): Promise<string | null> => {
    return useDialogStore.getState().showTextEdit(opts)
  }

  // Clipboard + file-save bridges for pane extensions. The desktop webview
  // (WKWebView) rejects programmatic `navigator.clipboard` writes and ignores
  // `<a download>` clicks, so panes route through these; on the web both fall
  // back to the browser APIs. See platform.ts for the Tauri detection.
  ;(window as any).__zemCopyText = async (text: string): Promise<void> => {
    if (isTauri()) {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('set_clipboard_text', { text })
      return
    }
    await navigator.clipboard.writeText(text)
  }
  ;(window as any).__zemSaveFile = async (
    data: string,
    defaultName?: string,
    opts?: { base64?: boolean },
  ): Promise<string | null> => {
    if (isTauri()) {
      const { invoke } = await import('@tauri-apps/api/core')
      return invoke('save_file', {
        data,
        base64Encoded: opts?.base64 ?? false,
        defaultName: defaultName ?? null,
      })
    }
    const href = opts?.base64
      ? `data:application/octet-stream;base64,${data}`
      : `data:text/plain;charset=utf-8,${encodeURIComponent(data)}`
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.download = defaultName || 'download'
    anchor.click()
    return null
  }

  // Wire config sync/fallbacks BEFORE initConfig so the persisted config is
  // pushed back into pane + app stores once config finishes loading.
  setupConfigSync()
  bootMark('main: bridges and config sync wired')

  // One same-origin request says whether this page is served by `zem-web` and
  // whether this browser is on its machine. Everything host-backed reads that
  // answer, so it completes before config is loaded — and before the server
  // list, which a host-owned page reads from the host rather than from storage.
  probeHost()
    .then(() => syncConnectionsFromHost())
    .then(() => initConfig())
    .then(() => {
    // Render the shell immediately. ServerLoader establishes the selected
    // server URL/UUID first, then bootstraps pane descriptors through its
    // onServerReady callback. This avoids calling /api/addon with empty auth
    // headers before React has initialized the connection state.
    bootMark('main: rendering the shell')
    root.render(
      <StrictMode>
        <LoadingOverlay />
        <AppProviders>
          <ServerLoader onServerReady={registerPanes}>
            <RootLayout />
          </ServerLoader>
        </AppProviders>
      </StrictMode>,
    )
    requestAnimationFrame(() => bootMark('main: first frame after render'))
  })
}
