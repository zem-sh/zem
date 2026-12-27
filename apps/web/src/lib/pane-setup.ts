import { syncRegisteredPaneConfigs, getConfig } from './config'
import { updatePaneConfig, savePaneSetting } from './zoom'
import { addonApi, layoutApi, paneApi, queryApi, mutationApi } from './api'
import { paneRegistry, setPaneVariableTransport } from '@zem-sh/pane'
import { requestWsToken, onBaseUrlChange, getCurrentUserUuid, authHeaders } from './api-client'
import {
  loadPaneExtensions,
  loadLayoutExtensions,
  setPaneAddonApi,
  setPaneTokenProvider,
  setPaneServerUrl,
  setPaneUserUuid,
  setPaneAuthHeaders,
  setPaneConfigHelpers,
  setPaneSettings,
  setPaneTunnelApi,
} from './pane-runtime'
import { createPaneTunnelApi } from './pane-tunnel'
import { useConnectionStore, type ServerConfig } from '@/store/connection-store'
import { usePaneStatusStore } from '@/store/pane-status-store'
import { setAddonPaneVariants } from '@/store/pane-variants-store'
import { canManageExtensions, installCoreExtension } from './platform'
import type { AddonError, AddonMeta } from './api/types'

/**
 * Bootstrap the pane system for the active server. Pane renderers are NOT
 * imported statically — the host serves them from ~/.zem/extensions and the
 * web app loads the core bundle at runtime (see pane-runtime.ts).
 */
let cleanupBaseUrlListeners: (() => void) | undefined
let paneBootstrapGeneration = 0

function isCurrentGeneration(generation: number): boolean {
  return generation === paneBootstrapGeneration
}

/**
 * Whether the bootstrap that started for `expected` is still about the server
 * the app is on.
 *
 * Identity is the id and the address — the pane catalog belongs to a server, not
 * to who we are on it. `uuid` is deliberately not compared: the connect that
 * triggers this bootstrap is what fills it in (whoami), so the snapshot the
 * caller holds is always one identity behind and the comparison would reject
 * every first catalog fetch.
 */
function isCurrentServer(expected: ServerConfig | undefined): boolean {
  if (!expected) return true
  const current = useConnectionStore.getState().getActiveServer()
  return current?.id === expected.id
    && current.address === expected.address
}

async function syncPaneKindsForGeneration(expectedServer: ServerConfig | undefined, generation: number): Promise<AddonMeta[] | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return null
    try {
      const addons = await addonApi.listInstalled()
      // A server switch or newer bootstrap may have happened while the
      // request was in flight. Never publish an old response.
      if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return null
      setAddonPaneVariants(addons)
      paneRegistry.setServerIds(addons.flatMap(addon => (addon.panes ?? []).map(pane => pane.id)))
      return addons
    } catch {
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)))
    }
  }
  return null
}

/** Refresh only the addon variant catalog (e.g. after addon settings change). */
export async function refreshPaneVariants(): Promise<void> {
  try {
    const addons = await addonApi.listInstalled()
    setAddonPaneVariants(addons)
  } catch {
    // The next full catalog sync retries.
  }
}

export async function syncServerPaneKinds(expectedServer?: ServerConfig): Promise<boolean> {
  const generation = ++paneBootstrapGeneration
  return await syncPaneKindsForGeneration(expectedServer, generation) !== null
}

export async function registerPanes(expectedServer?: ServerConfig): Promise<boolean> {
  const generation = ++paneBootstrapGeneration
  // Until this settles, a pane whose descriptor is not registered yet is still
  // on its way: renderers show a loading state rather than "Unknown pane".
  paneRegistry.setLoading(true)
  try {
    return await bootstrapPanes(expectedServer, generation)
  } finally {
    // A newer bootstrap owns the flag; only the current one may clear it.
    if (isCurrentGeneration(generation)) paneRegistry.setLoading(false)
  }
}

async function bootstrapPanes(expectedServer: ServerConfig | undefined, generation: number): Promise<boolean> {
  // A fresh bootstrap re-evaluates the core; hide any previous notice until the
  // catalog and bundle have been checked again.
  usePaneStatusStore.getState().setStatus('unknown')
  // Invalidate descriptors from a previous server before switching catalogs.
  // A failed fetch must not leave the old server's pane kinds advertised.
  if (expectedServer && isCurrentServer(expectedServer)) {
    paneRegistry.setServerIds([])
    setAddonPaneVariants([])
  }
  const addons = await syncPaneKindsForGeneration(expectedServer, generation)
  if (!addons) return false
  if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return false

  // The server treats `sh.zem.base` as its built-in core addon and is the only
  // source of the pane catalog. Without it the server declares no panes, so the
  // layout would render empty; surface that instead of failing silently.
  const coreAddonPresent = addons.some(addon => addon.is_core)

  // Inject shared runtime deps first; they are applied to each pane module as
  // it loads (and re-applied on every change below).
  const unwrap = (r: { success: boolean; data: unknown; error?: AddonError }) => {
    if (!r.success) throw new Error(r.error?.message ?? 'Addon operation failed')
    return r.data
  }
  // Pane code calls these with its bare pane kind; the addon API is keyed by
  // the extension id and the qualified pane id. The factory binds each bundle
  // to the extension that loaded it, so panes from different addons can use the
  // same bare kind without colliding.
  setPaneAddonApi((extensionId) => {
    const paneIdOf = (paneKind: string) =>
      paneKind.includes(':') ? paneKind : `${extensionId}:${paneKind}`
    const addonIdOf = (paneKind: string) => paneIdOf(paneKind).split(':')[0]!
    const targetOf = (paneKind: string, paneId?: number) =>
      paneId != null && paneId > 0
        ? { scope: 'pane' as const, pane: paneIdOf(paneKind), pane_id: paneId }
        : { scope: 'pane' as const, pane: paneIdOf(paneKind) }
    return {
      runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) =>
        queryApi.run(query, { addon: addonIdOf(paneKind), target: targetOf(paneKind, paneId), params }).then(unwrap),
      runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) =>
        mutationApi.run(mutation, { addon: addonIdOf(paneKind), target: targetOf(paneKind, paneId), params }).then(unwrap),
      // A pane's own dynamic icon: no addon round trip, the server resolves it
      // against the icon the user chose and broadcasts the change like any
      // other pane update.
      setPaneIcon: async (paneId: number, icon: string) => {
        await paneApi.update(paneId, { temp_icon: icon })
      },
    }
  })

  // Token provider for pane WebSocket connections (terminal PTY transport).
  setPaneTokenProvider(async (kind: string, resourceId?: number) => {
    return requestWsToken({ kind: kind as any, resource_id: resourceId })
  })

  setPaneConfigHelpers(updatePaneConfig, getConfig as () => { terminal: Record<string, unknown>; browser: Record<string, unknown> })
  setPaneSettings(savePaneSetting)
  setPaneUserUuid(getCurrentUserUuid())
  // Panes make some requests themselves. They need the focused server's
  // credential — none for a local server, a bearer token for a paired one —
  // or those requests 401 against a remote server.
  setPaneAuthHeaders(() => authHeaders())

  // Browser panes that render through the server: this machine's host serves
  // the pane's iframe from a loopback proxy and tunnels its requests to the
  // server. The host is what serves this page, so it is there in the desktop
  // shell and in a plain browser alike.
  setPaneTunnelApi(createPaneTunnelApi())

  // Relay base URL changes to pane modules (WebSocket connections etc.). The
  // listener replays the current URL immediately, so the pane runtime knows the
  // server address before the core extension bundle is loaded below. The
  // variable transport follows the same URL, which also drops the variables a
  // previous server resolved.
  cleanupBaseUrlListeners?.()
  cleanupBaseUrlListeners = onBaseUrlChange(url => {
    setPaneServerUrl(url)
    setPaneVariableTransport({ serverUrl: url, authHeaders: () => authHeaders() })
  })

  // Load the core pane extension bundle; it self-registers every pane it ships
  // into the shared pane registry. When the server declares the core panes but
  // the bundle cannot be served, the host is missing the extension.
  const coreExtensionLoaded = await loadPaneExtensions()
  try {
    const engines = await layoutApi.engines()
    await loadLayoutExtensions(engines.filter(engine => !engine.builtin).map(engine => engine.id))
  } catch (err) {
    console.warn('[pane-setup] failed to load layout extensions:', err)
  }
  if (!isCurrentGeneration(generation) || !isCurrentServer(expectedServer)) return false

  usePaneStatusStore.getState().setStatus(
    coreAddonPresent
      ? (coreExtensionLoaded ? 'ok' : 'core-extension-missing')
      : 'core-addon-missing',
  )

  // Re-sync the persisted config to all newly-registered panes. The initial
  // syncStores during initConfig() fires before any panes register, so pane
  // settings (e.g. `onConfigChange`) would never receive the loaded config.
  syncRegisteredPaneConfigs()

  return true
}

/**
 * Re-run the pane bootstrap for the active server. Used by the "core missing"
 * notice to retry once the addon appears or the server is reachable again.
 */
export async function retryCorePaneSystem(): Promise<void> {
  await registerPanes()
}

/**
 * Download the core pane extension through the host, then retry the bootstrap
 * so its panes register. The desktop shell uses IPC; a web host (e.g. the Vite
 * dev server) exposes an install endpoint. A host that can do neither reports a
 * clear error instead of pretending to install.
 */
export async function installCoreExtensionAndReload(): Promise<void> {
  const store = usePaneStatusStore.getState()
  store.setError(null)

  if (!canManageExtensions()) {
    store.setError('This host cannot install extensions. Place the core bundle in ~/.zem/extensions/sh.zem.base.')
    return
  }

  store.setInstalling(true)
  try {
    await installCoreExtension()
  } catch (err) {
    store.setError(err instanceof Error ? err.message : String(err))
    store.setInstalling(false)
    return
  }
  store.setInstalling(false)

  await registerPanes()
}
