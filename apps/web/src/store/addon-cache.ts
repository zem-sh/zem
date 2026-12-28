import { addonApi, type AddonOperationParam } from '@/lib/api'

export type AddonOperationScope = 'server' | 'session' | 'pane'

const PARAM_TYPES = new Set<AddonOperationParam['type']>([
  'string',
  'textarea',
  'number',
  'integer',
  'boolean',
  'select',
  'path',
])

function normalizeOperationParams(
  params: AddonOperationParam[] | undefined,
): AddonOperationParam[] {
  if (!Array.isArray(params)) return []
  return params
    .filter(param => typeof param?.name === 'string' && param.name.trim() !== '')
    .map(param => {
      const choices = Array.isArray(param.choices)
        ? param.choices
            .filter(choice => typeof choice?.value === 'string' && choice.value !== '')
            .map(choice => ({
              value: choice.value,
              label: choice.label || choice.value,
            }))
        : []
      const paramType =
        param.type && PARAM_TYPES.has(param.type)
          ? param.type
          : choices.length > 0
            ? 'select'
            : 'string'
      return {
        name: param.name,
        type: paramType,
        title: param.title || '',
        description: param.description || '',
        required: param.required === true,
        default: typeof param.default === 'string' ? param.default : '',
        placeholder: param.placeholder || '',
        choices,
      }
    })
}

export interface AddonOperationDef {
  addonId: string
  addonName: string
  name: string
  title?: string
  icon?: string
  kind: 'query' | 'mutation'
  description: string
  scope: AddonOperationScope
  /** Qualified pane id for pane operations; absent for server/session operations. */
  pane?: string
  requiresInstance: boolean
  /** Declared input schema; empty means the client falls back to raw JSON. */
  params: AddonOperationParam[]
}

class AddonOperationCache {
  private serverOperations: AddonOperationDef[] = []
  private sessionOperations: AddonOperationDef[] = []
  private paneOperations = new Map<string, AddonOperationDef[]>()
  private loaded = false
  private loading: Promise<void> | null = null
  /** Bumped by invalidate() so an in-flight fetch cannot commit stale results. */
  private generation = 0

  async loadAll(): Promise<void> {
    if (this.loaded) return
    // Concurrent callers (idle prefetch plus an open palette) share one fetch
    // instead of each pulling every addon manifest.
    if (this.loading) return this.loading
    const generation = this.generation
    const pending = (async () => {
      const metas = await addonApi.listInstalled()
      const server: AddonOperationDef[] = []
      const session: AddonOperationDef[] = []
      const pane = new Map<string, AddonOperationDef[]>()
      await Promise.allSettled(metas.map(async meta => {
        try {
          const manifest = await addonApi.getManifest(meta.id)
          for (const operation of manifest.operations ?? []) {
            const scope: AddonOperationScope =
              operation.scope === 'server' || operation.scope === 'session'
                ? operation.scope
                : 'pane'
            const base: AddonOperationDef = {
              addonId: meta.id,
              addonName: meta.name || meta.id,
              name: operation.name,
              title: operation.title || undefined,
              icon: operation.icon || undefined,
              kind: operation.kind === 'query' ? 'query' : 'mutation',
              description: operation.description || '',
              scope,
              requiresInstance: false,
              params: normalizeOperationParams(operation.params),
            }
            if (scope === 'pane') {
              if (!operation.pane) continue
              const definition: AddonOperationDef = {
                ...base,
                pane: operation.pane,
                requiresInstance: operation.requires_instance !== false,
              }
              const entries = pane.get(operation.pane) ?? []
              entries.push(definition)
              pane.set(operation.pane, entries)
            } else {
              const definition: AddonOperationDef = { ...base }
              if (scope === 'server') {
                server.push(definition)
              } else {
                session.push(definition)
              }
            }
          }
        } catch {
          // One unavailable addon must not hide operations from other addons.
        }
      }))
      // An invalidate() during the fetch discards this result entirely.
      if (generation !== this.generation) return
      this.serverOperations = server
      this.sessionOperations = session
      this.paneOperations = pane
      this.loaded = true
    })()
    this.loading = pending
    try {
      await pending
    } finally {
      // Only clear our own flight: an invalidate() during the fetch may have
      // already started a newer one that must not be dropped.
      if (this.loading === pending) this.loading = null
    }
  }

  /** Pane-scoped operations declared for a qualified pane id. */
  async getOperationsForKind(paneKind: string): Promise<AddonOperationDef[]> {
    await this.loadAll()
    return this.paneOperations.get(paneKind) ?? []
  }

  /** All pane-independent operations for one top-level scope. */
  async getOperationsByScope(
    scope: Exclude<AddonOperationScope, 'pane'>,
  ): Promise<AddonOperationDef[]> {
    await this.loadAll()
    return scope === 'server' ? this.serverOperations : this.sessionOperations
  }

  async getServerOperations(): Promise<AddonOperationDef[]> {
    return this.getOperationsByScope('server')
  }

  async getSessionOperations(): Promise<AddonOperationDef[]> {
    return this.getOperationsByScope('session')
  }

  invalidate(): void {
    this.serverOperations = []
    this.sessionOperations = []
    this.paneOperations.clear()
    this.loaded = false
    this.loading = null
    this.generation++
  }

  invalidateKind(paneKind: string): void {
    this.paneOperations.delete(paneKind)
  }
}

export const addonCache = new AddonOperationCache()
