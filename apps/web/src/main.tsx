import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import '../../../packages/stats-pane/dist/styles.css'
import './index.css'
import './components/dotmatrix-loader.css'

import { RootLayout } from './routes/__root'
import { AppProviders } from './components/app-providers'
import { WorkspaceLoader } from './components/workspace-loader'
import { LoadingOverlay } from './components/loading-overlay'
import { initConfig } from './lib/config'
import { registerPanes } from './lib/pane-setup'
import { setupConfigSync } from './lib/config-sync'

// ── Boot sequence ─────────────────────────────────────────────────────────────

// 1. Initialize config, then wire config-dependent sync
const rootElement = document.getElementById('root')!

if (!(window as any).__zemReactRoot) {
  // Register pane types and wire addon APIs (idempotent)
  registerPanes()

  const root = ReactDOM.createRoot(rootElement)
  ;(window as any).__zemReactRoot = root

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
