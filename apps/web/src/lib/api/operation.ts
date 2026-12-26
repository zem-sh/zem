import { apiPost } from '../api-client'
import {
  ERR_ADDON_BASE,
  ERR_ADDON_PERMISSION_DENIED,
  type AddonError,
  type AddonOperationTarget,
} from './types'

export type AddonOperationKind = 'query' | 'mutation'
export type AddonOperationParams = string | Record<string, unknown>
export type AddonOperationScope = 'server' | 'session' | 'pane'

export interface AddonOperationResult<T = unknown> {
  success: boolean
  data: T
  error?: AddonError
}

export interface RunAddonOperationOptions {
  addon: string
  target: AddonOperationTarget
  params?: AddonOperationParams
  serverId?: string
  role?: string | null
}

export class AddonOperationError extends Error {
  readonly code: number
  readonly addonError: AddonError

  constructor(error: AddonError) {
    super(error.message)
    this.name = 'AddonOperationError'
    this.code = error.code
    this.addonError = error
  }
}

/** Whether a role may invoke an operation kind locally. The server still enforces access. */
export function canInvokeAddonOperation(kind: AddonOperationKind, role?: string | null): boolean {
  if (kind === 'query') return true
  return role !== 'read_only'
}

/** Resolve an explicit host target; never infer a session or pane from server focus. */
export function resolveAddonOperationTarget(
  spec: { scope: AddonOperationScope; pane?: string; requiresInstance?: boolean },
  context: { sessionId?: number | null; pane?: { id?: number | null } | null } = {},
): AddonOperationTarget {
  if (spec.scope === 'server') return { scope: 'server' }
  if (spec.scope === 'session') {
    const sessionId = context.sessionId
    if (sessionId == null || sessionId <= 0) {
      throw new Error('session-scoped operation requires an explicit session id')
    }
    return { scope: 'session', session_id: sessionId }
  }
  if (!spec.pane) throw new Error('pane-scoped operation is missing its pane kind')
  if (spec.requiresInstance === false) return { scope: 'pane', pane: spec.pane }
  const paneId = context.pane?.id
  if (paneId == null || paneId <= 0) {
    throw new Error('pane operation requires an active pane instance')
  }
  return { scope: 'pane', pane: spec.pane, pane_id: paneId }
}

export function serializeAddonParams(params?: AddonOperationParams): string {
  if (params == null) return '{}'
  if (typeof params === 'string') return params
  const serialized = JSON.stringify(params)
  if (serialized === undefined) throw new Error('addon operation params must be JSON-serializable')
  return serialized
}

function normalizeAddonError(value: unknown): AddonError | undefined {
  if (value == null || value === '') return undefined
  if (typeof value === 'string') {
    return { code: ERR_ADDON_BASE, message: value }
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.message === 'string') {
      return {
        code: typeof record.code === 'number' ? record.code : ERR_ADDON_BASE,
        message: record.message,
      }
    }
    return { code: ERR_ADDON_BASE, message: JSON.stringify(value) }
  }
  return { code: ERR_ADDON_BASE, message: String(value) }
}

function parseAddonResultPayload(raw: string | null | undefined): unknown {
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    // Preserve raw add-on output instead of silently turning it into an empty object.
    return raw
  }
}

export async function runAddonOperation<T = unknown>(
  kind: 'queries' | 'mutations',
  name: string,
  opts: RunAddonOperationOptions,
): Promise<AddonOperationResult<T>> {
  const operationKind: AddonOperationKind = kind === 'queries' ? 'query' : 'mutation'
  if (!canInvokeAddonOperation(operationKind, opts.role)) {
    return {
      success: false,
      data: undefined as T,
      error: {
        code: ERR_ADDON_PERMISSION_DENIED,
        message: 'Insufficient permissions',
      },
    }
  }

  const res = await apiPost<{
    data?: { is_final?: boolean; result?: string | null; error?: unknown }
  }>(
    `/api/addon/${opts.addon}/${kind}/${name}`,
    {
      params: serializeAddonParams(opts.params),
      target: opts.target,
    },
    opts.serverId,
  )
  const envelope = res.data ?? {}
  const error = normalizeAddonError(envelope.error)
  return {
    success: !error,
    data: (error ? undefined : parseAddonResultPayload(envelope.result)) as T,
    error,
  }
}

async function executeAddonOperation<T>(
  kind: 'queries' | 'mutations',
  addonId: string,
  name: string,
  opts: Omit<RunAddonOperationOptions, 'addon'>,
): Promise<T> {
  const result = await runAddonOperation<T>(kind, name, { addon: addonId, ...opts })
  if (!result.success) {
    throw new AddonOperationError(
      result.error ?? { code: ERR_ADDON_BASE, message: 'Add-on operation failed' },
    )
  }
  return result.data
}

/** Execute a query and return its parsed result, throwing a coded AddonOperationError. */
export async function addonQuery<T>(
  addonId: string,
  query: string,
  params: Record<string, unknown>,
  target: AddonOperationTarget,
  serverId?: string,
): Promise<T> {
  return executeAddonOperation<T>('queries', addonId, query, { target, params, serverId })
}

/** Execute a mutation and return its parsed result, throwing a coded AddonOperationError. */
export async function addonMutation<T>(
  addonId: string,
  mutation: string,
  params: Record<string, unknown>,
  target: AddonOperationTarget,
  serverId?: string,
): Promise<T> {
  return executeAddonOperation<T>('mutations', addonId, mutation, { target, params, serverId })
}

export const queryApi = {
  run: <T = unknown>(
    query: string,
    opts: RunAddonOperationOptions,
  ) => runAddonOperation<T>('queries', query, opts),
}

export const mutationApi = {
  run: <T = unknown>(
    mutation: string,
    opts: RunAddonOperationOptions,
  ) => runAddonOperation<T>('mutations', mutation, opts),
}
