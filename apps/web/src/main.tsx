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
import { useStatusBarStore, type SelectMode } from './store/status-bar-store'

// ── Boot sequence ─────────────────────────────────────────────────────────────

// 1. Wire config-dependent sync, then initialize config (which pushes persisted
//    values into the pane + app stores).
const rootElement = document.getElementById('root')!

if (!(window as any).__zemReactRoot) {
  // Guard against pane CSS leaking into host-app global styles before any pane
  // stylesheets are injected (must run before registerPanes).
  installPaneCssGuard()

  // Register pane types and wire addon APIs (idempotent)
  registerPanes()

  const root = ReactDOM.createRoot(rootElement)
    ; (window as any).__zemReactRoot = root

  // Global bridge so panes (separate packages) can toggle select mode
  // without importing the app store directly.
  ;(window as any).__zemSetSelectMode = (v: SelectMode) => {
    useStatusBarStore.getState().setSelectMode(v)
  }

  // Wire config sync/fallbacks BEFORE initConfig so the persisted config is
  // pushed back into pane + app stores once config finishes loading.
  setupConfigSync()

  initConfig().then(async () => {
    root.render(
      <StrictMode>
        <LoadingOverlay />
        <AppProviders>
          <WorkspaceLoader>
            <RootLayout />
          </WorkspaceLoader>
        </AppProviders>
      </StrictMode>,
    )
  })
}
