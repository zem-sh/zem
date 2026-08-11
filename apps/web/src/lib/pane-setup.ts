import { syncRegisteredPaneConfigs } from './config'
import { register, setAddonApi as setTerminalAddonApi, setTokenProvider as setTerminalTokenProvider, setServerUrl as setTerminalServerUrl } from '@zem/terminal-pane'
import { register as registerExplorer, setServerUrl as setExplorerServerUrl, setWorkspaceId as setExplorerWorkspaceId } from '@zem/explorer-pane'
import { register as registerEmpty, setAddonApi as setEmptyAddonApi } from '@zem/empty-pane'
import { register as registerStats, setAddonApi as setStatsAddonApi } from '@zem/stats-pane'
import { register as registerVersionControl, setAddonApi as setVersionControlAddonApi } from '@zem/version-control-pane'
import { register as registerNotes, setAddonApi as setNotesAddonApi } from '@zem/markdown-notes-pane'
import { addonApi, queryApi, mutationApi } from './api'
import { paneRegistry } from '@zem/pane'
import { requestWsToken, onBaseUrlChange } from './api-client'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'
import type { AddonError } from './api/types'

/**
 * Register all built-in pane types and wire up the addon API.
 * Call once at app boot.
 */
let cleanupBaseUrlListeners: (() => void) | undefined
let cleanupWorkspaceSubscription: (() => void) | undefined
let paneBootstrapGeneration = 0

function isCurrentGeneration(generation: number): boolean {
  return generation === paneBootstrapGeneration
}

function isCurrentServer(expected: ServerConfig | undefined): boolean {
  if (!expected) return true
  const current = useConnectionStore.getState().getActiveServer()
  return current?.id === expected.id
    && current.address === expected.address
    && current.uuid === expected.uuid
}

async function syncPaneKindsForGeneration(expectedServer: ServerConfig | undefined, generation: number): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return false
    try {
      const addons = await addonApi.listInstalled()
      // A server switch or newer bootstrap may have happened while the
      // request was in flight. Never publish an old response.
      if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return false
      paneRegistry.setServerKinds(addons.flatMap(addon => addon.panes ?? []))
      return true
    } catch {
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)))
    }
  }
  return false
}

export async function syncServerPaneKinds(expectedServer?: ServerConfig): Promise<boolean> {
  const generation = ++paneBootstrapGeneration
  return syncPaneKindsForGeneration(expectedServer, generation)
}

export async function registerPanes(expectedServer?: ServerConfig): Promise<boolean> {
  const generation = ++paneBootstrapGeneration
  // Invalidate descriptors from a previous server before switching catalogs.
  // A failed fetch must not leave the old server's pane kinds advertised.
  if (expectedServer && isCurrentServer(expectedServer)) paneRegistry.setServerKinds([])
  if (!await syncPaneKindsForGeneration(expectedServer, generation)) return false
  if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return false
  register()
  registerExplorer()
  registerEmpty()
  registerStats()
  registerVersionControl()
  registerNotes()

  // Inject addon API into panes. Queries and mutations are distinct
  // self-explanatory endpoints (read-only vs mutating), routed by addon ID.
  const unwrap = (r: { success: boolean; data: unknown; error?: AddonError }) => {
    if (!r.success) throw new Error(r.error?.message ?? 'Addon operation failed')
    return r.data
  }
  const addonApiImpl = {
    runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) =>
      queryApi.run(query, { addon: paneKind, pane: paneKind, params, paneId }).then(unwrap),
    runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) =>
      mutationApi.run(mutation, { addon: paneKind, pane: paneKind, params, paneId }).then(unwrap),
  }
  setTerminalAddonApi(addonApiImpl)
  setEmptyAddonApi(addonApiImpl)
  setStatsAddonApi(addonApiImpl)
  setVersionControlAddonApi(addonApiImpl)
  setNotesAddonApi(addonApiImpl)

  // Set up token provider for terminal pane WebSocket connections
  setTerminalTokenProvider(async (kind: string, resourceId?: number) => {
    return requestWsToken({ kind: kind as any, resource_id: resourceId })
  })

  // Relay base URL changes to pane packages for WebSocket connections. The
  // listener replays the current URL immediately, which is important because
  // WorkspaceLoader initializes the URL before this server-dependent setup.
  if (!isCurrentGeneration(generation)) return false
  cleanupBaseUrlListeners?.()
  cleanupBaseUrlListeners = onBaseUrlChange(url => setTerminalServerUrl(url))
  const cleanupExplorerBaseUrl = onBaseUrlChange(url => setExplorerServerUrl(url))
  const previousCleanup = cleanupBaseUrlListeners
  cleanupBaseUrlListeners = () => {
    previousCleanup()
    cleanupExplorerBaseUrl()
  }

  // Relay active workspace so panes can send workspace_id with addon commands
  // (the backend rejects commands from workspace viewers). Replace the old
  // subscription when the active server/workspace is bootstrapped again.
  cleanupWorkspaceSubscription?.()
  const applyWorkspaceId = () => {
    const ws = useConnectionStore.getState().activeWorkspace
    setExplorerWorkspaceId(ws?.workspaceId ?? null)
  }
  applyWorkspaceId()
  cleanupWorkspaceSubscription = useConnectionStore.subscribe(applyWorkspaceId)

  // Re-sync the persisted config to all newly-registered panes. The initial
  // syncStores during initConfig() fires before any panes register, so pane
  // settings (e.g. `onConfigChange`) would never receive the loaded config.
  syncRegisteredPaneConfigs()

  return true
}
