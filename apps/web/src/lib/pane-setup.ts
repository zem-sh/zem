import { syncRegisteredPaneConfigs, updateConfig, getConfig } from './config'
import { addonApi, queryApi, mutationApi } from './api'
import { paneRegistry } from '@zem-sh/pane'
import { requestWsToken, onBaseUrlChange, getCurrentUserUuid } from './api-client'
import {
  loadPaneExtensions,
  setPaneAddonApi,
  setPaneTokenProvider,
  setPaneServerUrl,
  setPaneUserUuid,
  setPaneWorkspaceId,
  setPaneConfigHelpers,
} from './pane-runtime'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'
import type { AddonError } from './api/types'

/**
 * Bootstrap the pane system for the active server. Pane renderers are NOT
 * imported statically — they are installed as extensions on the server
 * (~/.zem/extensions) and loaded at runtime through the extension API.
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

  // Inject shared runtime deps first; they are applied to each pane module as
  // it loads (and re-applied on every change below).
  const unwrap = (r: { success: boolean; data: unknown; error?: AddonError }) => {
    if (!r.success) throw new Error(r.error?.message ?? 'Addon operation failed')
    return r.data
  }
  setPaneAddonApi({
    runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) =>
      queryApi.run(query, { addon: paneKind, pane: paneKind, params, paneId }).then(unwrap),
    runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) =>
      mutationApi.run(mutation, { addon: paneKind, pane: paneKind, params, paneId }).then(unwrap),
  })

  // Token provider for pane WebSocket connections (terminal PTY transport).
  setPaneTokenProvider(async (kind: string, resourceId?: number) => {
    return requestWsToken({ kind: kind as any, resource_id: resourceId })
  })

  setPaneConfigHelpers(updateConfig, getConfig as () => { terminal: Record<string, unknown> })
  setPaneUserUuid(getCurrentUserUuid())

  // Load pane renderers dynamically from the server's extension catalog. Each
  // extension bundle self-registers into the shared pane registry.
  await loadPaneExtensions()
  if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return false

  // Relay base URL changes to pane modules (WebSocket connections etc.). The
  // listener replays the current URL immediately, which is important because
  // WorkspaceLoader initializes the URL before this server-dependent setup.
  cleanupBaseUrlListeners?.()
  cleanupBaseUrlListeners = onBaseUrlChange(url => setPaneServerUrl(url))

  // Relay active workspace so panes can send workspace_id with addon commands
  // (the backend rejects commands from workspace viewers). Replace the old
  // subscription when the active server/workspace is bootstrapped again.
  cleanupWorkspaceSubscription?.()
  const applyWorkspaceId = () => {
    const ws = useConnectionStore.getState().activeWorkspace
    setPaneWorkspaceId(ws?.workspaceId ?? null)
  }
  applyWorkspaceId()
  cleanupWorkspaceSubscription = useConnectionStore.subscribe(applyWorkspaceId)

  // Re-sync the persisted config to all newly-registered panes. The initial
  // syncStores during initConfig() fires before any panes register, so pane
  // settings (e.g. `onConfigChange`) would never receive the loaded config.
  syncRegisteredPaneConfigs()

  return true
}
