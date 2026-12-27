/**
 * Pane extension authoring API.
 *
 * A pane extension declares its panes with `definePane()` and returns the
 * bundle with `defineExtension()`. The host loads the bundle and hands the
 * resulting object every shared runtime service — addon operations, tokens,
 * the server URL, settings persistence, the browser tunnel — through a single
 * `setHostDeps` call. This mirrors a server addon's `Addon::new().pane(…)`
 * builder: registration, lazy loading and host-dependency plumbing live here
 * instead of in every extension entry.
 *
 * ```ts
 * // host.ts — one shared runtime per extension, imported by every pane chunk.
 * export const host = createExtensionHost()
 *
 * // extension.ts — the entry module the host imports.
 * export default defineExtension({
 *   host,
 *   panes: [
 *     definePane({
 *       kind: 'hello',
 *       title: 'Hello',
 *       icon: HelloIcon,
 *       lazy: () => import('./hello'),
 *     }),
 *   ],
 * })
 * ```
 */
import { useSyncExternalStore } from 'react'
import type { ComponentType } from 'react'
import { createPaneAddonClient, type PaneAddonApi, type PaneAddonClient } from './addon'
import { readPaneSettings, type PaneSettingsWriter } from './pane-settings'
import type { PaneTunnelApi } from './pane-tunnel'
import { paneRegistry } from './registry'
import type { PaneComponentProps, PaneDescriptor } from './types'

/** Fetches a short-lived token for a pane stream (terminal PTY, remote browsers). */
export type PaneTokenProvider = (kind: string, resourceId?: number) => Promise<string>

/** Legacy config helpers kept for extensions that still read `config.terminal` / `config.browser`. */
export interface PaneHostConfigHelpers {
  update: (section: string, key: string, value: unknown) => void
  get: () => { terminal: Record<string, unknown>; browser: Record<string, unknown> }
}

/** Every shared service the host provides to an extension bundle. */
export interface PaneExtensionHostDeps {
  /** Id of the extension being loaded, e.g. `sh.zem.base`. */
  extensionId?: string
  /** Add-on operation bridge bound to this extension's id. */
  addonApi?: PaneAddonApi
  tokenProvider?: PaneTokenProvider
  /** Base URL of the active server, e.g. `http://127.0.0.1:7777`. */
  serverUrl?: string
  userUuid?: string
  /** Headers panes attach to their own `fetch` calls against a paired server. */
  authHeaders?: () => Record<string, string>
  configHelpers?: PaneHostConfigHelpers
  /** Persists one key in a pane kind's opaque `pane_settings` record. */
  paneSettings?: PaneSettingsWriter
  /** The browser-pane tunnel API, or `null` when this client cannot host it. */
  tunnelApi?: PaneTunnelApi | null
}

/**
 * Live view of the host services for one extension. Every getter reads the
 * latest injected value, so pane code can hold on to `host` across lazy loads
 * and server switches without tracking injections itself.
 */
export interface PaneExtensionHost {
  /** Id of the extension the host loaded, once injected. */
  readonly extensionId: string | undefined
  /** Add-on client; calls are no-ops until the host injects its API. */
  readonly addon: PaneAddonClient
  query: <T = unknown>(
    paneKind: string,
    query: string,
    params?: Record<string, unknown>,
    paneId?: number,
  ) => Promise<T>
  mutate: <T = unknown>(
    paneKind: string,
    mutation: string,
    params?: Record<string, unknown>,
    paneId?: number,
  ) => Promise<T>
  setPaneIcon: (paneId: number, icon: string) => Promise<void>
  /** Persist one key in a pane kind's opaque settings record. */
  saveSetting: (kind: string, key: string, value: unknown) => void
  /** Extract a pane kind's stored record from an `onConfigChange` snapshot. */
  readSettings: (config: Record<string, unknown> | null | undefined, kind: string) => Record<string, unknown>
  readonly serverUrl: string
  /** `serverUrl` with the `http` scheme swapped for `ws`; empty before injection. */
  readonly webSocketUrl: string
  readonly userUuid: string | undefined
  readonly tokenProviderAvailable: boolean
  /** Fetch a stream token; rejects when the host has not injected a provider. */
  token: (kind: string, resourceId?: number) => Promise<string>
  authHeaders: () => Record<string, string>
  updateConfig: (section: string, key: string, value: unknown) => void
  getConfig: () => { terminal: Record<string, unknown>; browser: Record<string, unknown> }
  readonly tunnelApi: PaneTunnelApi | null
  /** Notified whenever the host injects or updates a service. */
  subscribe: (listener: () => void) => () => void
  /** Monotonic revision for `useSyncExternalStore`. */
  getVersion: () => number
  /** Host-only: replace the services panes read. */
  applyDeps: (deps: PaneExtensionHostDeps) => void
}

const NO_CONFIG = { terminal: {}, browser: {} }

/**
 * Create the shared runtime for one extension. Export it from a module every
 * pane imports so lazy chunks and the entry see the same instance.
 */
export function createExtensionHost(): PaneExtensionHost {
  const state: {
    extensionId?: string
    tokenProvider?: PaneTokenProvider
    serverUrl?: string
    userUuid?: string
    authHeaders?: () => Record<string, string>
    configHelpers?: PaneHostConfigHelpers
    paneSettings?: PaneSettingsWriter
    tunnelApi?: PaneTunnelApi | null
  } = {}

  let client = createPaneAddonClient({
    runPaneQuery: async () => null,
    runPaneMutation: async () => null,
  })
  let version = 0
  const listeners = new Set<() => void>()

  const host: PaneExtensionHost = {
    get extensionId() {
      return state.extensionId
    },
    get addon() {
      return client
    },
    query: (paneKind, query, params, paneId) => client.query(paneKind, query, params, paneId),
    mutate: (paneKind, mutation, params, paneId) => client.mutate(paneKind, mutation, params, paneId),
    setPaneIcon: (paneId, icon) => client.setPaneIcon(paneId, icon),
    saveSetting: (kind, key, value) => {
      state.paneSettings?.(kind, key, value)
    },
    readSettings: (config, kind) => readPaneSettings(config, kind),
    get serverUrl() {
      return state.serverUrl ?? ''
    },
    get webSocketUrl() {
      return (state.serverUrl ?? '').replace(/^http/, 'ws')
    },
    get userUuid() {
      return state.userUuid
    },
    get tokenProviderAvailable() {
      return state.tokenProvider !== undefined
    },
    token: async (kind, resourceId) => {
      if (!state.tokenProvider) throw new Error('Token provider not configured')
      return state.tokenProvider(kind, resourceId)
    },
    authHeaders: () => state.authHeaders?.() ?? {},
    updateConfig: (section, key, value) => {
      state.configHelpers?.update(section, key, value)
    },
    getConfig: () => state.configHelpers?.get() ?? NO_CONFIG,
    get tunnelApi() {
      return state.tunnelApi ?? null
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getVersion: () => version,
    applyDeps: (deps) => {
      if (deps.extensionId !== undefined) state.extensionId = deps.extensionId
      if (deps.addonApi) {
        client = createPaneAddonClient(deps.addonApi)
      }
      if (deps.tokenProvider) state.tokenProvider = deps.tokenProvider
      if (deps.serverUrl !== undefined) state.serverUrl = deps.serverUrl
      if (deps.userUuid !== undefined) state.userUuid = deps.userUuid
      if (deps.authHeaders) state.authHeaders = deps.authHeaders
      if (deps.configHelpers) state.configHelpers = deps.configHelpers
      if (deps.paneSettings) state.paneSettings = deps.paneSettings
      if (deps.tunnelApi !== undefined) state.tunnelApi = deps.tunnelApi
      version += 1
      for (const listener of listeners) listener()
    },
  }

  return host
}

/** Subscribe a React component to host-service changes and return the host. */
export function useExtensionHost(host: PaneExtensionHost): PaneExtensionHost {
  useSyncExternalStore(host.subscribe, host.getVersion, host.getVersion)
  return host
}

/** The module shape a lazy pane loader resolves to (a default-exported component). */
export interface PaneComponentModule {
  default: ComponentType<PaneComponentProps>
}

/**
 * A pane definition: descriptor metadata plus either an eager `component` or a
 * `lazy` loader. `lazy` is usually just `() => import('./index')`, with the
 * pane module default-exporting its component.
 */
export interface PaneDefinition extends Omit<PaneDescriptor, 'component' | 'lazyComponent'> {
  component?: ComponentType<PaneComponentProps>
  lazy?: () => Promise<PaneComponentModule>
}

/** Turn a declarative pane definition into the descriptor the registry stores. */
export function definePane(definition: PaneDefinition): PaneDescriptor {
  const { lazy, component, ...descriptor } = definition
  if (!lazy && !component) {
    throw new Error(`pane '${definition.kind}' must define a component or a lazy loader`)
  }
  if (lazy && component) {
    throw new Error(`pane '${definition.kind}' cannot define both a component and a lazy loader`)
  }
  return lazy ? { ...descriptor, lazyComponent: lazy } : { ...descriptor, component }
}

export interface PaneExtensionOptions {
  /** The panes this extension ships; registration order is menu order. */
  panes: readonly PaneDescriptor[]
  /**
   * Shared runtime created with `createExtensionHost()`. Omit it when pane
   * modules do not need host services; the extension then creates its own.
   */
  host?: PaneExtensionHost
}

/** The object a bundle exports for the host to load and register. */
export interface PaneExtension {
  readonly host: PaneExtensionHost
  readonly panes: readonly PaneDescriptor[]
  /** Register every declared pane into the shared registry. */
  register: () => void
  /** Remove this extension's panes from the shared registry. */
  unregister: () => void
  /** Host-only: deliver the current shared services to this extension. */
  setHostDeps: (deps: PaneExtensionHostDeps) => void
}

/**
 * Bundle pane definitions into the single object the host loads. The SDK owns
 * registration, teardown and dependency delivery; the bundle only declares
 * what it ships.
 */
export function defineExtension(options: PaneExtensionOptions): PaneExtension {
  const host = options.host ?? createExtensionHost()
  const panes = [...options.panes]

  return {
    host,
    panes,
    register: () => {
      for (const pane of panes) paneRegistry.register(pane)
    },
    unregister: () => {
      const prefix = host.extensionId ? `${host.extensionId}:` : ''
      for (const pane of [...panes].reverse()) paneRegistry.unregister(`${prefix}${pane.kind}`)
    },
    setHostDeps: (deps) => host.applyDeps(deps),
  }
}
