import { StrictMode, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import './index.css'
import '@maal/empty-pane/styles.css'
import '@maal/explorer-pane/styles.css'

// Import the generated route tree
import { routeTree } from './routeTree.gen'
import { ThemeProvider } from './components/theme-provider'
import { TooltipProvider } from './components/ui/tooltip'
import { SidebarProvider } from './components/ui/sidebar'
import { PaneProvider, paneRegistry } from '@maal/pane'
import { useTilingStore } from './store/tiling-store'
import { registerTerminalPane, setConfigHelpers } from '@maal/terminal-pane'
import { registerExplorerPane } from '@maal/explorer-pane'
import { registerEmptyPane } from '@maal/empty-pane'
import { loadSession, loadScrollbacks, loadSessionIntoStore, setupAutoSave } from './store/session-store'
import { initConfig, updateConfig, getConfig, registerStoreSync, reloadConfig, type MaalConfig } from './lib/config'

registerTerminalPane()
registerExplorerPane()
registerEmptyPane()

setConfigHelpers(updateConfig, getConfig as () => { terminal: Record<string, unknown> })

registerStoreSync((config: MaalConfig) => {
  const tiling = useTilingStore.getState()
  tiling.setPadding(config.layout.padding)
  tiling.setBorderSize(config.layout.border_size)
  tiling.setBackgroundTransparency(config.appearance.background_transparency)
  tiling.setBackdropFilter(config.appearance.backdrop_filter)
  tiling.setNoiseAmount(config.appearance.noise_amount)
  tiling.setActivePaneOpacity(config.appearance.active_pane_opacity)
  tiling.setInactivePaneOpacity(config.appearance.inactive_pane_opacity)
  tiling.setActiveBorderColor(config.appearance.active_border_color)
  tiling.setInactiveBorderColor(config.appearance.inactive_border_color)
  tiling.setBackgroundColor(config.appearance.background_color)
  tiling.setPaneBackgroundColor(config.appearance.pane_background_color)

  for (const pane of paneRegistry.getAll()) {
    pane.onConfigChange?.(config as unknown as Record<string, unknown>)
  }
})

function PaneProviderWrapper({ children }: { children: React.ReactNode }) {
  const focusPaneByUuid = useTilingStore(s => s.focusPaneByUuid)
  return <PaneProvider focusPaneByUuid={focusPaneByUuid}>{children}</PaneProvider>
}

function SessionLoader({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cleanup: (() => void) | undefined
    void (async () => {
      const saved = await loadSession()
      if (saved) {
        loadSessionIntoStore(saved)
        await loadScrollbacks(saved)
      }
      cleanup = setupAutoSave()
      setReady(true)
    })()
    return () => cleanup?.()
  }, [])

  if (!ready) return null

  return <>{children}</>
}

// Create a new router instance
const router = createRouter({ routeTree })

// Register the router instance for type safety
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Initialize config and render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)

  initConfig().then(async () => {
    const { listen } = await import('@tauri-apps/api/event')
    await listen('config-changed', () => {
      reloadConfig()
    })

    root.render(
      <StrictMode>
        <ThemeProvider defaultTheme="dark">
          <TooltipProvider>
            <SidebarProvider>
              <PaneProviderWrapper>
                <SessionLoader>
                  <RouterProvider router={router} />
                </SessionLoader>
              </PaneProviderWrapper>
            </SidebarProvider>
          </TooltipProvider>
        </ThemeProvider>
      </StrictMode>,
    )
  })
}
