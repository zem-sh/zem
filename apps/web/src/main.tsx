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

// ── Boot sequence ─────────────────────────────────────────────────────────────

// 1. Initialize config, then wire config-dependent sync
const rootElement = document.getElementById('root')!

if (!(window as any).__zemReactRoot) {
  // Guard against pane CSS leaking into host-app global styles before any pane
  // stylesheets are injected (must run before registerPanes).
  installPaneCssGuard()

  // Register pane types and wire addon APIs (idempotent)
  registerPanes()

  const root = ReactDOM.createRoot(rootElement)
    ; (window as any).__zemReactRoot = root

  initConfig().then(async () => {
    setupConfigSync()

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
