import { StrictMode, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import '@zem/empty-pane/styles.css'
import '@zem/explorer-pane/styles.css'
import '@zem/stats-pane/styles.css'

import { RootLayout } from './routes/__root'
import { ThemeProvider } from './components/theme-provider'
import { TooltipProvider } from './components/ui/tooltip'
import { SidebarProvider } from './components/ui/sidebar'
import { PaneProvider, paneRegistry } from '@zem/pane'
import { useEventsWatcher } from '@/lib/queries'
import { useLayoutStore } from './store/layout-store'
import { useAppearanceStore } from './store/appearance-store'
import { registerTerminalPane, setConfigHelpers, setAddonApi as setTerminalAddonApi } from '@zem/terminal-pane'
import { registerExplorerPane } from '@zem/explorer-pane'
import { registerEmptyPane, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { registerStatsPane, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { loadSession, loadSessionIntoStore, setupAutoSave } from './store/session-store'
import { initConfig, updateConfig, getConfig, registerStoreSync, registerConfigFallback, type ZemConfig } from './lib/config'
import { getThemeColors } from './lib/theme'
import { commandApi } from './lib/api'
import { setQueryClient } from './lib/queries'
import { WorkspacesProvider } from './components/workspaces-provider'
import { useServerStore } from './store/server-store'
import { createClient, hasClient } from './lib/connect-client'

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

function resolveThemeMode(config: ZemConfig): 'dark' | 'light' {
  if (config.general.theme === 'light') return 'light'
  if (config.general.theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

registerConfigFallback('appearance.pane_background_color', (config: ZemConfig) => {
  const colors = getThemeColors('default', resolveThemeMode(config))
  return colors?.['--card'] ?? ''
})

// Border colors default to CSS variable references so they stay theme-reactive
registerConfigFallback('appearance.active_border_color', () => 'hsl(var(--border))')
registerConfigFallback('appearance.inactive_border_color', () => 'hsl(var(--border))')

registerStoreSync((config: ZemConfig) => {
  const layout = useLayoutStore.getState()
  const appearance = useAppearanceStore.getState()
  layout.setBorderSize(config.layout.border_size)
  appearance.setSidebarBackgroundTransparency(config.appearance.sidebar_background_transparency)
  appearance.setSidebarBackgroundColor(config.appearance.sidebar_background_color)
  appearance.setNoiseAmount(config.appearance.noise_amount)
  appearance.setActivePaneOpacity(config.appearance.active_pane_opacity)
  appearance.setInactivePaneOpacity(config.appearance.inactive_pane_opacity)
  appearance.setActiveBorderColor(config.appearance.active_border_color)
  appearance.setInactiveBorderColor(config.appearance.inactive_border_color)
  appearance.setPaneBackgroundColor(config.appearance.pane_background_color)
  appearance.setBackgroundType((config.appearance.background_type || 'solid') as any)
  appearance.setBackground(config.appearance.background || '')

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
      const activeServer = useServerStore.getState().getActiveServer()
      if (activeServer && !hasClient()) {
        try {
          createClient(activeServer.address)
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

  if (!ready) return null

  return <>{children}</>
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
