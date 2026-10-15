/**
 * Runtime pane loader + shared dependency bridge.
 *
 * Built-in panes are discovered from a local registry (builtin-panes.ts). The
 * loader always consumes the BUILT bundles: in dev they are served through
 * Vite's /@fs transform (so react / @zem-sh/pane resolve to the app's own
 * instances and nothing new needs optimizing), in production from the web
 * app's own static directory. Pane source edits require a rebuild
 * (`pnpm build:panes`).
 *
 * Pane modules follow a small convention: they export optional dependency
 * setters (`setAddonApi`, `setServerUrl`, `setUserUuid`, `setWorkspaceId`,
 * `setTokenProvider`, `setConfigHelpers`) and a `register()` function that
 * self-registers their PaneDescriptor into the shared paneRegistry. The app
 * never imports a pane package directly.
 */
import { paneRegistry, paneRendererRegistry } from '@zem-sh/pane'
import type { ComponentType } from 'react'
import type { PaneComponentProps } from '@zem-sh/pane'
import { BUILT_IN_PANE_DEFS, paneEntryUrl, type BuiltInPaneDef } from './builtin-panes'

export interface PaneAddonApi {
  runPaneQuery: (paneKind: string, query: string, params?: string, paneId?: number) => Promise<unknown>
  runPaneMutation: (paneKind: string, mutation: string, params?: string, paneId?: number) => Promise<unknown>
}

type PaneModule = Record<string, unknown>

interface RuntimeDeps {
  addonApi?: PaneAddonApi
  tokenProvider?: (kind: string, resourceId?: number) => Promise<string>
  serverUrl?: string
  userUuid?: string
  workspaceId?: number | null
  configHelpers?: {
    update: (section: string, key: string, value: unknown) => void
    get: () => { terminal: Record<string, unknown> }
  }
}

const deps: RuntimeDeps = {}
const modulesByKind = new Map<string, PaneModule>()

let activeTerminalTheme: string | undefined

// ── Shared dependency injection ─────────────────────────────────────────────

function applyToModules(name: string, ...args: unknown[]): void {
  for (const mod of modulesByKind.values()) {
    const fn = (mod as Record<string, unknown>)[name]
    if (typeof fn === 'function') (fn as (...a: unknown[]) => void).apply(mod, args)
  }
}

export function setPaneAddonApi(api: PaneAddonApi): void {
  deps.addonApi = api
  applyToModules('setAddonApi', api)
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

export function setPaneWorkspaceId(workspaceId: number | null): void {
  deps.workspaceId = workspaceId
  applyToModules('setWorkspaceId', workspaceId)
}

export function setPaneConfigHelpers(
  update: (section: string, key: string, value: unknown) => void,
  get: () => { terminal: Record<string, unknown> },
): void {
  deps.configHelpers = { update, get }
  applyToModules('setConfigHelpers', update, get)
}

/**
 * Bridge for the app → terminal pane theme. The terminal pane owns its theme
 * store; this forwards the active theme (also stashing it so a terminal pane
 * that loads later starts with the right theme). No-op until it loads.
 */
export function setTerminalActiveTheme(theme: string): void {
  activeTerminalTheme = theme
  const terminal = modulesByKind.get('terminal')
  ;(terminal as { useTerminalSettings?: { getState?: () => { setActiveTheme?: (t: string) => void } } } | undefined)
    ?.useTerminalSettings?.getState?.()?.setActiveTheme(theme)
}

function injectDeps(mod: PaneModule): void {
  const m = mod as Record<string, unknown>
  if (deps.addonApi) (m.setAddonApi as ((a: PaneAddonApi) => void) | undefined)?.(deps.addonApi)
  if (deps.tokenProvider) (m.setTokenProvider as ((t: (k: string, r?: number) => Promise<string>) => void) | undefined)?.(deps.tokenProvider)
  if (deps.serverUrl !== undefined) (m.setServerUrl as ((u: string) => void) | undefined)?.(deps.serverUrl)
  if (deps.userUuid !== undefined) (m.setUserUuid as ((u: string) => void) | undefined)?.(deps.userUuid)
  if (deps.workspaceId !== undefined) (m.setWorkspaceId as ((w: number | null) => void) | undefined)?.(deps.workspaceId)
  if (deps.configHelpers) {
    ;(m.setConfigHelpers as ((u: (s: string, k: string, v: unknown) => void, g: () => { terminal: Record<string, unknown> }) => void) | undefined)?.(
      deps.configHelpers.update,
      deps.configHelpers.get,
    )
  }
}

// ── Extension discovery + loading ───────────────────────────────────────────

/**
 * Load pane renderers from the local built-in registry. The built bundles are
 * consumed in both dev (via Vite's /@fs transform) and production (static
 * /extensions dir).
 */
export async function loadPaneExtensions(): Promise<void> {
  const isDev = import.meta.env.DEV
  const serverKinds = paneRegistry.getServerKinds() ?? []

  for (const def of BUILT_IN_PANE_DEFS) {
    if (!serverKinds.includes(def.kind)) continue
    if (paneRegistry.get(def.kind) && modulesByKind.has(def.kind)) continue

    await loadPaneModule(def, paneEntryUrl(def, isDev))
  }
}

async function loadPaneModule(
  def: BuiltInPaneDef,
  entryUrl: string,
): Promise<void> {
  let mod: PaneModule | undefined
  try {
    mod = (await import(/* @vite-ignore */ entryUrl)) as PaneModule
  } catch (err) {
    const hint = import.meta.env.DEV ? ' — run `pnpm build:panes` first' : ''
    console.warn(`[pane-runtime] failed to import "${entryUrl}"${hint}:`, err)
  }

  const register = (mod as { register?: () => void } | undefined)?.register

  if (mod && typeof register === 'function') {
    injectDeps(mod)
    modulesByKind.set(def.kind, mod)
    register.call(mod)

    if (def.kind === 'terminal' && activeTerminalTheme !== undefined) {
      ;(mod as { useTerminalSettings?: { getState?: () => { setActiveTheme?: (t: string) => void } } })
        ?.useTerminalSettings?.getState?.()?.setActiveTheme(activeTerminalTheme)
    }
  } else if (mod) {
    injectDeps(mod)
    modulesByKind.set(def.kind, mod)
    paneRegistry.register({
      kind: def.kind,
      title: def.title,
      icon: () => null,
      description: def.description,
      lazyComponent: () => import(/* @vite-ignore */ entryUrl),
    })
  } else {
    paneRegistry.register({
      kind: def.kind,
      title: def.title,
      icon: () => null,
      description: def.description,
      lazyComponent: () => import(/* @vite-ignore */ entryUrl),
    })
  }

  if (!paneRendererRegistry.has(def.kind)) {
    paneRendererRegistry.register({
      kind: def.kind,
      title: def.title,
      icon: def.icon,
      description: def.description,
      component: () => import(/* @vite-ignore */ entryUrl) as unknown as Promise<{ default: ComponentType<PaneComponentProps> }>,
    })
  }
}
