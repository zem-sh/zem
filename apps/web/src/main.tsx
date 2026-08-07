import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'
import './components/dotmatrix-loader.css'

import { RootLayout } from './routes/__root'
import { AppProviders } from './components/app-providers'
import { WorkspaceLoader } from './components/workspace-loader'
import { LoadingOverlay } from './components/loading-overlay'
import { initConfig } from './lib/config'
import { registerPanes } from './lib/pane-setup'
import { installPaneCssGuard } from './lib/pane-css-guard'
import { setupConfigSync } from './lib/config-sync'
import { useStatusBarStore, type SelectMode, type TerminalMode } from './store/status-bar-store'
import { useLayoutStore } from './store/layout-store'

// ── Boot sequence ─────────────────────────────────────────────────────────────

// 1. Wire config-dependent sync, then initialize config (which pushes persisted
//    values into the pane + app stores).
const rootElement = document.getElementById('root')!

if (!(window as any).__zemReactRoot) {
  // Guard against pane CSS leaking into host-app global styles before any pane
  // stylesheets are injected (must run before registerPanes).
  installPaneCssGuard()

  const root = ReactDOM.createRoot(rootElement)
    ; (window as any).__zemReactRoot = root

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

  // Wire config sync/fallbacks BEFORE initConfig so the persisted config is
  // pushed back into pane + app stores once config finishes loading.
  setupConfigSync()

  initConfig().then(() => {
    // Render the shell immediately. WorkspaceLoader establishes the selected
    // server URL/UUID first, then bootstraps pane descriptors through its
    // onServerReady callback. This avoids calling /api/addon with empty auth
    // headers before React has initialized the connection state.
    root.render(
      <StrictMode>
        <LoadingOverlay />
        <AppProviders>
          <WorkspaceLoader onServerReady={registerPanes}>
            <RootLayout />
          </WorkspaceLoader>
        </AppProviders>
      </StrictMode>,
    )
  })
}
