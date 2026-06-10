import { StrictMode, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
import { registerTerminalPane, setConfigHelpers, setAddonApi as setTerminalAddonApi } from '@maal/terminal-pane'
import { registerExplorerPane } from '@maal/explorer-pane'
import { registerEmptyPane, setAddonApi as setEmptyAddonApi } from '@maal/empty-pane'
import { registerStatsPane, setAddonApi as setStatsAddonApi } from '@maal/stats-pane'
import { loadSession, loadSessionIntoStore, setupAutoSave } from './store/session-store'
import { initConfig, updateConfig, getConfig, registerStoreSync, type MaalConfig } from './lib/config'
import { addonApi } from './lib/api'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

registerTerminalPane()
registerExplorerPane()
registerEmptyPane()
registerStatsPane()

// Inject addon API into panes
const addonApiImpl = {
  runPaneCommand: addonApi.runPaneCommand
}
setTerminalAddonApi(addonApiImpl)
setEmptyAddonApi(addonApiImpl)
setStatsAddonApi(addonApiImpl)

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
        // Notify about missing servers (non-blocking)
        if (saved.servers?.length) {
          try {
            const { serverApi } = await import('@/lib/api')
            const current = await serverApi.list()
            const missing = saved.servers.filter(s =>
              !current.some(sv => sv.uuid === s.uuid)
            )
            if (missing.length > 0) {
              console.warn('[session] Missing servers:', missing.map(s => s.name).join(', '))
            }
          } catch {
            // Server unreachable — continue with local state
          }
        }
        await loadSessionIntoStore(saved)
      }

      // Sync workspaces from server (creates local tiles for server workspaces)
      const { useTilingStore } = await import('./store/tiling-store')
      await useTilingStore.getState().refreshFromServer()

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
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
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
        </QueryClientProvider>
      </StrictMode>,
    )
  })
}
