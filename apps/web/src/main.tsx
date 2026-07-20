import { StrictMode, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '../../../packages/stats-pane/dist/styles.css'
import './index.css'

import { RootLayout } from './routes/__root'
import { ThemeProvider } from './components/theme-provider'
import { TooltipProvider } from './components/ui/tooltip'
import { SidebarProvider } from './components/ui/sidebar'
import { PaneProvider, paneRegistry } from '@zem/pane'
import { useEventsWatcher } from '@/lib/queries'
import { useLayoutStore } from './store/layout-store'
import { useSettingsStore } from './store/settings-store'
import { useThemeVariantStore } from './store/theme-store'
import { registerTerminalPane, setConfigHelpers, setAddonApi as setTerminalAddonApi, setTokenProvider as setTerminalTokenProvider } from '@zem/terminal-pane'
import { registerExplorerPane } from '@zem/explorer-pane'
import { registerEmptyPane, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { registerStatsPane, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { loadWorkspace, loadWorkspaceIntoStore, setupAutoSave } from './store/connection-store'
import { initConfig, updateConfig, getConfig, registerStoreSync, registerConfigFallback, type ZemConfig } from './lib/config'
import { getThemeColors } from './lib/theme'
import { commandApi } from './lib/api'
import { setQueryClient } from './lib/queries'
import { ProjectsProvider } from './components/projects-provider'
import { useConnectionStore } from './store/connection-store'
import { setBaseUrl, getBaseUrl, setCurrentUserUuid, requestWsToken } from './lib/api-client'
import { LoadingOverlay } from './components/loading-overlay'
import { useLoaderStore } from './store/loader-store'
import './components/dotmatrix-loader.css'
import { ToastProvider } from './components/toast-provider'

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

// Set up token provider for terminal pane WebSocket connections
setTerminalTokenProvider(async (kind: string, resourceId?: number) => {
  return requestWsToken({ kind: kind as any, resource_id: resourceId })
})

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
  updates.backgroundColor = a.sidebar_background_color
  updates.paneBackgroundColor = a.pane_background_color
  updates.layoutBackground = a.background

  useSettingsStore.setState(updates)
  useThemeVariantStore.setState({ variant: config.general.theme_variant || 'default' })

  for (const pane of paneRegistry.getAll()) {
    pane.onConfigChange?.(config as unknown as Record<string, unknown>)
  }
})

function PaneProviderWrapper({ children }: { children: React.ReactNode }) {
  const focusPaneById = useLayoutStore(s => s.focusPaneById)
  return <PaneProvider focusPaneById={focusPaneById}>{children}</PaneProvider>
}

function WorkspaceLoader({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)

  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    void (async () => {
      // Skip if no active workspace (welcome screen handles its own health checks)
      const activeServer = useConnectionStore.getState().getActiveServer()
      const currentWorkspace = useConnectionStore.getState().activeWorkspace
      if (!activeServer || !currentWorkspace) {
        if (!cancelled) setReady(true)
        return
      }

      // Check server health before loading workspace
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 3000)
        const res = await fetch(`${activeServer.address}/api/user/info`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'X-User-UUID': activeServer.uuid,
          },
          signal: controller.signal,
        })
        clearTimeout(timeout)
        if (!res.ok) throw new Error('not ok')
      } catch {
        if (!cancelled) setReady(true)
        return
      }

      if (!getBaseUrl()) {
        setBaseUrl(activeServer.address)
        setCurrentUserUuid(activeServer.uuid)
      }

      try {
        const saved = await loadWorkspace()
        if (!cancelled && saved) {
          await loadWorkspaceIntoStore(saved)
        }
      } catch (e) {
        // Ignore workspace load errors when no server is connected
      }

      if (!cancelled) {
        cleanup = setupAutoSave()
        setReady(true)
        setTimeout(() => useLoaderStore.getState().hide(), 500)
      }
    })()
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [activeWorkspace?.workspaceId])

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
              <ToastProvider>
                <SidebarProvider>
                  <PaneProviderWrapper>
                    <ProjectsProvider>
                      <WorkspaceLoader>
                        <RootLayout />
                      </WorkspaceLoader>
                    </ProjectsProvider>
                  </PaneProviderWrapper>
                </SidebarProvider>
              </ToastProvider>
            </TooltipProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </StrictMode>,
    )
  })
}
