/**
 * Runtime pane loader + shared dependency bridge.
 *
 * The panes are provided by extensions (the core one is `sh.zem.base`, see
 * core-extension.ts); zem itself ships no pane sources. Each extension's
 * bundle is loaded once and self-registers every pane it ships into the shared
 * registry, so the host only injects the shared runtime dependencies and calls
 * `register()`.
 *
 * The bundle is served by the host's extension gateway (see
 * extensions-bridge.ts): Vite serves ~/.zem/extensions in dev (so react /
 * @zem-sh/pane resolve to the app's own instances) and the Tauri shell or a
 * static host serves the same path in production. The zem server is not
 * involved, so an extension loads without a server extension API.
 *
 * The extension module follows a small convention: it exports optional
 * dependency setters (`setAddonApi`, `setServerUrl`, `setUserUuid`,
 * `setAuthHeaders`, `setTokenProvider`, `setConfigHelpers`,
 * `useTerminalSettings`)
 * and a `register()` function that self-registers its PaneDescriptors into the
 * shared paneRegistry. The app never imports a pane package directly.
 */
import { paneRegistry } from '@zem-sh/pane'
import { bootMark, bootSpan } from './boot-log'
import { CORE_EXTENSION_ID, CORE_PANE_IDS } from './core-extension'
import { extensionEntryUrl } from './extensions-bridge'
import type { PaneTunnelApi } from './pane-tunnel'

export interface PaneAddonApi {
  runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) => Promise<unknown>
  runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) => Promise<unknown>
  /**
   * Set the pane's dynamic icon — the one that changes with what the pane is
   * showing (a site's favicon, an agent's mark). An empty string clears it and
   * the pane falls back to its own icon. An icon the user picked by hand still
   * wins over this.
   */
  setPaneIcon: (paneId: number, icon: string) => Promise<void>
}

/**
 * Build the addon API for one extension. Pane code addresses itself by its
 * bare kind, so the API must know which extension is calling to qualify it.
 */
export type PaneAddonApiFactory = (extensionId: string) => PaneAddonApi

type PaneModule = Record<string, unknown>

interface RuntimeDeps {
  addonApiFactory?: PaneAddonApiFactory
  tokenProvider?: (kind: string, resourceId?: number) => Promise<string>
  serverUrl?: string
  userUuid?: string
  /**
   * Headers a pane must attach to its own `fetch` calls. Empty for a local
   * server, which recognises the socket; a `Bearer` header for a paired one.
   * A provider rather than a string so a token that changes on re-pair is
   * picked up without re-injecting every module.
   */
  authHeaders?: () => Record<string, string>
  configHelpers?: {
    update: (section: string, key: string, value: unknown) => void
    get: () => { terminal: Record<string, unknown>; browser: Record<string, unknown> }
  }
  /**
   * The browser-pane tunnel API, or `null` when this client cannot host the
   * loopback proxy the pane's iframe loads from.
   */
  tunnelApi?: PaneTunnelApi | null
}

const deps: RuntimeDeps = {}
const modulesByExtension = new Map<string, PaneModule>()

// ── Shared dependency injection ─────────────────────────────────────────────

function applyToModules(name: string, ...args: unknown[]): void {
  // A module is loaded once per extension, but de-duplicate defensively.
  for (const mod of new Set(modulesByExtension.values())) {
    const fn = (mod as Record<string, unknown>)[name]
    if (typeof fn === 'function') (fn as (...a: unknown[]) => void).apply(mod, args)
  }
}

export function setPaneAddonApi(factory: PaneAddonApiFactory): void {
  deps.addonApiFactory = factory
  for (const [extensionId, mod] of modulesByExtension) {
    injectAddonApi(extensionId, mod)
  }
}

function injectAddonApi(extensionId: string, mod: PaneModule): void {
  const api = deps.addonApiFactory?.(extensionId)
  if (api) (mod.setAddonApi as ((a: PaneAddonApi) => void) | undefined)?.(api)
}

export function setPaneTokenProvider(provider: (kind: string, resourceId?: number) => Promise<string>): void {
  deps.tokenProvider = provider
  applyToModules('setTokenProvider', provider)
}

export function setPaneServerUrl(url: string): void {
  deps.serverUrl = url
  applyToModules('setServerUrl', url)
}

export function setPaneUserUuid(uuid: string): void {
  deps.userUuid = uuid
  applyToModules('setUserUuid', uuid)
}

/**
 * Hand pane modules the credential for the focused server.
 *
 * Panes issue some requests themselves (the explorer's remote connections, the
 * notes variable resolve), and those requests need the same authentication the
 * host's API client uses — otherwise a paired remote server answers them 401.
 */
export function setPaneAuthHeaders(provider: () => Record<string, string>): void {
  deps.authHeaders = provider
  applyToModules('setAuthHeaders', provider)
}

export function setPaneConfigHelpers(
  update: (section: string, key: string, value: unknown) => void,
  get: () => { terminal: Record<string, unknown>; browser: Record<string, unknown> },
): void {
  deps.configHelpers = { update, get }
  applyToModules('setConfigHelpers', update, get)
}

/** Hand pane modules the browser-pane tunnel API (null when unavailable). */
export function setPaneTunnelApi(api: PaneTunnelApi | null): void {
  deps.tunnelApi = api
  applyToModules('setTunnelApi', api)
}

function injectDeps(extensionId: string, mod: PaneModule): void {
  const m = mod as Record<string, unknown>
  injectAddonApi(extensionId, mod)
  if (deps.tokenProvider) (m.setTokenProvider as ((t: (k: string, r?: number) => Promise<string>) => void) | undefined)?.(deps.tokenProvider)
  if (deps.serverUrl !== undefined) (m.setServerUrl as ((u: string) => void) | undefined)?.(deps.serverUrl)
  if (deps.userUuid !== undefined) (m.setUserUuid as ((u: string) => void) | undefined)?.(deps.userUuid)
  if (deps.authHeaders) (m.setAuthHeaders as ((f: () => Record<string, string>) => void) | undefined)?.(deps.authHeaders)
  if (deps.configHelpers) {
    ;(m.setConfigHelpers as ((u: (s: string, k: string, v: unknown) => void, g: () => { terminal: Record<string, unknown>; browser: Record<string, unknown> }) => void) | undefined)?.(
      deps.configHelpers.update,
      deps.configHelpers.get,
    )
  }
  if (deps.tunnelApi !== undefined) {
    ;(m.setTunnelApi as ((a: PaneTunnelApi | null) => void) | undefined)?.(deps.tunnelApi)
  }
}

// ── Extension loading ───────────────────────────────────────────────────────

/** Per-extension import attempts, used to bypass a cached failed fetch on retry. */
const loadAttempts = new Map<string, number>()

/**
 * Load every extension the active server's catalog needs — one bundle per
 * extension id (the `<extension id>:` prefix of the catalog's pane ids). Each
 * bundle self-registers every pane it ships.
 *
 * Returns whether the CORE bundle is loaded (`true` also when there is nothing
 * to load because the server declares none of the core kinds). `false` means
 * the server expects the core panes but the host could not serve the bundle —
 * the signal the UI uses to offer an install/retry. A non-core extension that
 * fails to load is logged only; its panes simply do not appear.
 */
export async function loadPaneExtensions(): Promise<boolean> {
  const serverIds = paneRegistry.getServerIds() ?? []
  const needed = new Set<string>()
  for (const paneId of serverIds) {
    const separator = paneId.lastIndexOf(':')
    if (separator > 0) needed.add(paneId.slice(0, separator))
  }
  if (needed.size === 0) return true

  const coreNeeded = CORE_PANE_IDS.some(id => serverIds.includes(id))
  const ordered = [...needed].sort((a, b) =>
    (a === CORE_EXTENSION_ID ? -1 : b === CORE_EXTENSION_ID ? 1 : a.localeCompare(b)))
  let coreLoaded = !coreNeeded
  for (const extensionId of ordered) {
    const loaded = await loadExtension(extensionId)
    if (extensionId === CORE_EXTENSION_ID) coreLoaded = loaded
  }
  return coreLoaded
}

/** Load client bundles that render addon layout engines (`com.example.wm:i3`). */
export async function loadLayoutExtensions(engineIds: string[]): Promise<void> {
  const needed = new Set<string>()
  for (const engineId of engineIds) {
    const separator = engineId.lastIndexOf(':')
    if (separator > 0) needed.add(engineId.slice(0, separator))
  }
  for (const extensionId of [...needed].sort()) {
    await loadExtension(extensionId)
  }
}

async function loadExtension(extensionId: string): Promise<boolean> {
  const cached = modulesByExtension.get(extensionId)
  if (cached) {
    // A bootstrap re-run (server switch, reconnect, addon_list_changed) clears
    // the server catalog via setServerIds([]), which drops every registered
    // pane descriptor. The bundle is cached, so re-register its panes instead
    // of re-importing it.
    try {
      paneRegistry.registerFromExtension(extensionId, () =>
        (cached.register as () => void).call(cached))
      return true
    } catch (err) {
      console.warn(`[pane-runtime] failed to re-register the ${extensionId} extension:`, err)
      return false
    }
  }

  const url = extensionEntryUrl(extensionId)
  // The first attempt uses the clean URL so the host can cache the bundle;
  // a retry appends a token so a previously failed fetch is not reused.
  const attempts = loadAttempts.get(extensionId) ?? 0
  loadAttempts.set(extensionId, attempts + 1)
  const entry = attempts === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${attempts}`

  let mod: PaneModule
  try {
    mod = (await import(/* @vite-ignore */ entry)) as PaneModule
  } catch (err) {
    // Allow a later registerPanes() to retry (e.g. after the extension is
    // installed, or the server URL becomes available).
    const hint = extensionId === CORE_EXTENSION_ID && import.meta.env.DEV
      ? ' — is the sh.zem.base extension installed?'
      : ''
    console.warn(`[pane-runtime] failed to import the ${extensionId} extension "${entry}"${hint}:`, err)
    return false
  }

  const register = mod.register
  if (typeof register !== 'function') {
    console.warn(`[pane-runtime] ${extensionId} extension "${entry}" exports no register()`)
    return false
  }

  // The bundle registers bare pane kinds; the registry stamps them with the
  // extension id so the resulting pane ids match the server's catalog.
  injectDeps(extensionId, mod)
  modulesByExtension.set(extensionId, mod)
  try {
    paneRegistry.registerFromExtension(extensionId, () => (register as () => void).call(mod))
  } catch (err) {
    modulesByExtension.delete(extensionId)
    console.warn(`[pane-runtime] ${extensionId} extension "${entry}" failed to register:`, err)
    return false
  }

  return true
}
