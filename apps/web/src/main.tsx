import { StrictMode, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'

import { RootLayout } from './routes/__root'
import { ThemeProvider } from './components/theme-provider'
import { TooltipProvider } from './components/ui/tooltip'
import { SidebarProvider } from './components/ui/sidebar'
import { PaneProvider, paneRegistry } from '@zem/pane'
import { useEventsWatcher } from '@/lib/queries'
import { useLayoutStore } from './store/layout-store'
import { useSettingsStore } from './store/settings-store'
import { registerTerminalPane, setConfigHelpers, setAddonApi as setTerminalAddonApi } from '@zem/terminal-pane'
import { registerExplorerPane } from '@zem/explorer-pane'
import { registerEmptyPane, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { registerStatsPane, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { loadSession, loadSessionIntoStore, setupAutoSave } from './store/connection-store'
import { initConfig, updateConfig, getConfig, registerStoreSync, registerConfigFallback, type ZemConfig } from './lib/config'
import { getThemeColors } from './lib/theme'
import { commandApi } from './lib/api'
import { setQueryClient } from './lib/queries'
import { WorkspacesProvider } from './components/workspaces-provider'
import { useConnectionStore } from './store/connection-store'
import { setBaseUrl, getBaseUrl } from './lib/api-client'
import { LoadingOverlay } from './components/loading-overlay'
import { useLoaderStore } from './store/loader-store'
import './components/dotmatrix-loader.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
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

function resolveThemeMode(config: ZemConfig): 'dark' | 'light' {
  if (config.general.theme === 'light') return 'light'
  if (config.general.theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

registerConfigFallback('appearance.pane_background_color', (config: ZemConfig) => {
  const colors = getThemeColors('default', resolveThemeMode(config))
  return colors?.['--pane'] ?? ''
})

// Border colors default to CSS variable references so they stay theme-reactive
registerConfigFallback('appearance.active_border_color', () => 'hsl(var(--border))')
registerConfigFallback('appearance.inactive_border_color', () => 'hsl(var(--border))')

registerStoreSync((config: ZemConfig) => {
  const a = config.appearance
  const updates: Record<string, unknown> = {}

  updates.borderSize = config.layout.border_size
  updates.showPaneHeaders = config.layout.show_pane_headers
  updates.backgroundTransparency = a.sidebar_background_transparency
  updates.noiseAmount = a.noise_amount
  updates.activePaneOpacity = a.active_pane_opacity
  updates.inactivePaneOpacity = a.inactive_pane_opacity
  updates.activeBorderColor = a.active_border_color
  updates.inactiveBorderColor = a.inactive_border_color
  if (a.sidebar_background_color) updates.backgroundColor = a.sidebar_background_color
  if (a.pane_background_color) updates.paneBackgroundColor = a.pane_background_color
  if (a.background) updates.layoutBackground = a.background

  useSettingsStore.setState(updates)

  for (const pane of paneRegistry.getAll()) {
    pane.onConfigChange?.(config as unknown as Record<string, unknown>)
  }
})

function PaneProviderWrapper({ children }: { children: React.ReactNode }) {
  const focusPaneById = useLayoutStore(s => s.focusPaneById)
  return <PaneProvider focusPaneById={focusPaneById}>{children}</PaneProvider>
}

function SessionLoader({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cleanup: (() => void) | undefined
    void (async () => {
      // Initialize client from active server if available
      const activeServer = useConnectionStore.getState().getActiveServer()
      if (activeServer && !getBaseUrl()) {
        try {
          setBaseUrl(activeServer.address)
        } catch (e) {
          console.warn('[session] Failed to connect to active server:', e)
        }
      }

      try {
        const saved = await loadSession()
        if (saved) {
          await loadSessionIntoStore(saved)
        }
      } catch (e) {
        // Ignore session load errors when no server is connected
      }

      cleanup = setupAutoSave()
      setReady(true)
    })()
    return () => cleanup?.()
  }, [])

  useEffect(() => {
    if (!ready) return
    const startTime = performance.now()
    const minDisplay = 500
    requestAnimationFrame(() => {
      const remaining = Math.max(0, minDisplay - (performance.now() - startTime))
      setTimeout(() => useLoaderStore.getState().hide(), remaining)
    })
  }, [ready])

  if (!ready) return null

  return <>{children}</>
}

function EventsWatcher() {
  useEventsWatcher()
  return null
}

// Initialize config and render the app
const rootElement = document.getElementById('root')!
if (!(window as any).__zemReactRoot) {
  const root = ReactDOM.createRoot(rootElement)
    ; (window as any).__zemReactRoot = root

  initConfig().then(async () => {
    root.render(
      <StrictMode>
        <LoadingOverlay />
        <QueryClientProvider client={queryClient}>
          <EventsWatcher />
          <ThemeProvider defaultTheme="dark">
            <TooltipProvider>
              <SidebarProvider>
                <PaneProviderWrapper>
                  <WorkspacesProvider>
                    <SessionLoader>
                      <RootLayout />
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
