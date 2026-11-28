/**
 * Runtime pane loader + shared dependency bridge.
 *
 * The panes are provided by the core extension (`sh.zem.base`, see
 * core-extension.ts); zem itself ships no pane sources. Its single bundle is
 * loaded once and self-registers every pane into the shared registry, so the
 * host only injects the shared runtime dependencies and calls `register()`.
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
import { CORE_EXTENSION_ID, CORE_PANE_IDS, coreExtensionEntryUrl } from './core-extension'

export interface PaneAddonApi {
  runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) => Promise<unknown>
  runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) => Promise<unknown>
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
    get: () => { terminal: Record<string, unknown> }
  }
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
  get: () => { terminal: Record<string, unknown> },
): void {
  deps.configHelpers = { update, get }
  applyToModules('setConfigHelpers', update, get)
}

function injectDeps(extensionId: string, mod: PaneModule): void {
  const m = mod as Record<string, unknown>
  injectAddonApi(extensionId, mod)
  if (deps.tokenProvider) (m.setTokenProvider as ((t: (k: string, r?: number) => Promise<string>) => void) | undefined)?.(deps.tokenProvider)
  if (deps.serverUrl !== undefined) (m.setServerUrl as ((u: string) => void) | undefined)?.(deps.serverUrl)
  if (deps.userUuid !== undefined) (m.setUserUuid as ((u: string) => void) | undefined)?.(deps.userUuid)
  if (deps.authHeaders) (m.setAuthHeaders as ((f: () => Record<string, string>) => void) | undefined)?.(deps.authHeaders)
  if (deps.configHelpers) {
    ;(m.setConfigHelpers as ((u: (s: string, k: string, v: unknown) => void, g: () => { terminal: Record<string, unknown> }) => void) | undefined)?.(
      deps.configHelpers.update,
      deps.configHelpers.get,
    )
  }
}

// ── Core extension loading ──────────────────────────────────────────────────

/** The core extension bundle is imported (and registered) at most once. */
let coreExtensionLoaded = false
/** The loaded core module, kept so a bootstrap wipe can re-register its panes. */
let coreModule: PaneModule | null = null
/** Number of import attempts, used to bypass a cached failed fetch on retry. */
let loadAttempts = 0

/**
 * Load the core extension bundle when the active server declares any of the
 * pane kinds it provides. The bundle self-registers every pane it ships.
 *
 * Returns whether the bundle is loaded (`true` also when there is nothing to
 * load because the server declares none of the core kinds). `false` means the
 * server expects the core panes but the host could not serve the bundle — the
 * signal the UI uses to offer an install/retry.
 */
export async function loadPaneExtensions(): Promise<boolean> {
  const serverIds = paneRegistry.getServerIds() ?? []
  if (!CORE_PANE_IDS.some((id) => serverIds.includes(id))) return true

  if (coreModule) {
    // A bootstrap re-run (server switch, reconnect, addon_list_changed) clears
    // the server catalog via setServerIds([]), which drops every registered
    // pane descriptor. The bundle is cached, so re-register its panes instead
    // of re-importing it.
    try {
      paneRegistry.registerFromExtension(CORE_EXTENSION_ID, () =>
        (coreModule!.register as () => void).call(coreModule))
    } catch (err) {
      console.warn('[pane-runtime] failed to re-register the core extension:', err)
      return false
    }
    return true
  }

  coreExtensionLoaded = true
  const url = coreExtensionEntryUrl()
  // The first attempt uses the clean URL so the host can cache the ~4 MB bundle;
  // a retry appends a token so a previously failed fetch is not reused.
  const entry = loadAttempts === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${loadAttempts}`
  loadAttempts += 1
  return loadCoreExtension(entry)
}

async function loadCoreExtension(entryUrl: string): Promise<boolean> {
  let mod: PaneModule
  try {
    mod = (await import(/* @vite-ignore */ entryUrl)) as PaneModule
  } catch (err) {
    // Allow a later registerPanes() to retry (e.g. after the extension is
    // installed, or the server URL becomes available).
    coreExtensionLoaded = false
    const hint = import.meta.env.DEV ? ' — is the sh.zem.base extension installed?' : ''
    console.warn(`[pane-runtime] failed to import the core extension "${entryUrl}"${hint}:`, err)
    return false
  }

  const register = mod.register
  if (typeof register !== 'function') {
    coreExtensionLoaded = false
    console.warn(`[pane-runtime] core extension "${entryUrl}" exports no register()`)
    return false
  }

  // The bundle registers bare pane kinds; the registry stamps them with the
  // extension id so the resulting pane ids match the server's catalog.

  coreModule = mod
  injectDeps(CORE_EXTENSION_ID, mod)
  modulesByExtension.set(CORE_EXTENSION_ID, mod)
  try {
    paneRegistry.registerFromExtension(CORE_EXTENSION_ID, () => (register as () => void).call(mod))
  } catch (err) {
    coreExtensionLoaded = false
    console.warn(`[pane-runtime] core extension "${entryUrl}" failed to register:`, err)
    return false
  }

  return true
}
