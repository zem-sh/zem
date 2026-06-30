import { StrictMode, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import '@maal/empty-pane/styles.css'
import '@maal/explorer-pane/styles.css'
import '@maal/stats-pane/styles.css'

// Import the generated route tree
import { routeTree } from './routeTree.gen'
import { ThemeProvider } from './components/theme-provider'
import { TooltipProvider } from './components/ui/tooltip'
import { SidebarProvider } from './components/ui/sidebar'
import { PaneProvider, paneRegistry } from '@maal/pane'
import { useEventsWatcher } from '@/lib/queries'
import { useTilingStore } from './store/tiling-store'
import { registerTerminalPane, setConfigHelpers, setAddonApi as setTerminalAddonApi } from '@maal/terminal-pane'
import { registerExplorerPane } from '@maal/explorer-pane'
import { registerEmptyPane, setAddonApi as setEmptyAddonApi } from '@maal/empty-pane'
import { registerStatsPane, setAddonApi as setStatsAddonApi } from '@maal/stats-pane'
import { loadSession, loadSessionIntoStore, setupAutoSave } from './store/session-store'
import { initConfig, updateConfig, getConfig, registerStoreSync, registerConfigFallback, type MaalConfig } from './lib/config'
import { getThemeColors } from './lib/theme'
import { commandApi } from './lib/api'
import { setQueryClient } from './lib/queries'
import { WorkspacesProvider } from './components/workspaces-provider'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

setQueryClient(queryClient)

registerTerminalPane()
registerExplorerPane()
registerEmptyPane()
registerStatsPane()

// Inject addon API into panes
const addonApiImpl = {
  runPaneCommand: (paneKind: string, command: string, params?: string) =>
    commandApi.run(command, { pane: paneKind, params }).then(r => r.data)
}
setTerminalAddonApi(addonApiImpl)
setEmptyAddonApi(addonApiImpl)
setStatsAddonApi(addonApiImpl)

setConfigHelpers(updateConfig, getConfig as () => { terminal: Record<string, unknown> })

// ── Theme-derived config fallbacks ────────────────────────────────────────────
// These resolve appearance colors from the active theme when not explicitly set
// in the TOML config file.

function resolveThemeMode(config: MaalConfig): 'dark' | 'light' {
  if (config.general.theme === 'light') return 'light'
  if (config.general.theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

registerConfigFallback('appearance.background_color', (config: MaalConfig) => {
  const colors = getThemeColors('default', resolveThemeMode(config))
  return colors?.['--background'] ?? ''
})

registerConfigFallback('appearance.pane_background_color', (config: MaalConfig) => {
  const colors = getThemeColors('default', resolveThemeMode(config))
  return colors?.['--card'] ?? ''
})

// Border colors default to CSS variable references so they stay theme-reactive
registerConfigFallback('appearance.active_border_color', () => 'hsl(var(--border))')
registerConfigFallback('appearance.inactive_border_color', () => 'hsl(var(--border))')

registerStoreSync((config: MaalConfig) => {
  const tiling = useTilingStore.getState()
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
  const focusPaneById = useTilingStore(s => s.focusPaneById)
  return <PaneProvider focusPaneById={focusPaneById}>{children}</PaneProvider>
}

function SessionLoader({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cleanup: (() => void) | undefined
    void (async () => {
      const saved = await loadSession()
      if (saved) {
        if (saved.connections?.length) {
          try {
            const { connectionApi } = await import('@/lib/api')
            const current = await connectionApi.list()
            const missing = saved.connections.filter(s =>
              !current.some(sv => sv.name === s.name)
            )
            if (missing.length > 0) {
              console.warn('[session] Missing connections:', missing.map(s => s.name).join(', '))
            }
          } catch {
            // Connection unreachable — continue with local state
          }
        }
        await loadSessionIntoStore(saved)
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

function EventsWatcher() {
  useEventsWatcher()
  return null
}

// Initialize config and render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)

  initConfig().then(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <EventsWatcher />
          <ThemeProvider defaultTheme="dark">
            <TooltipProvider>
              <SidebarProvider>
                <PaneProviderWrapper>
                  <WorkspacesProvider>
                    <SessionLoader>
                      <RouterProvider router={router} />
                    </SessionLoader>
                  </WorkspacesProvider>
                </PaneProviderWrapper>
              </SidebarProvider>
            </TooltipProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </StrictMode>,
    )
  })
}
