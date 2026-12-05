import { useCallback, useSyncExternalStore } from 'react'

/**
 * Session variables for a pane, resolved by the server from the pane's own
 * session and that session's active environment — a pane can never read
 * another session's variables.
 *
 * Panes cannot receive server events themselves, so the host — which already
 * holds the `/ws/events` stream — pushes invalidations in here
 * (`invalidatePaneVariables`) whenever a variable or the active environment
 * changes, and every subscriber re-resolves through the authenticated
 * endpoint. Values are never pushed from the host, and nothing is kept across
 * servers: changing the server URL drops every cached entry.
 */

export interface PaneVariableTransport {
  /** Base URL of the focused server, e.g. `http://127.0.0.1:50051`. */
  serverUrl: string
  /**
   * Headers a pane's own requests need — empty for a local server, a `Bearer`
   * header for a paired one. Read per request so a re-pair is picked up.
   */
  authHeaders: () => Record<string, string>
}

export type PaneVariableStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface PaneVariablesSnapshot {
  status: PaneVariableStatus
  /** Resolved `KEY → value`; empty until the first successful resolve. */
  variables: ReadonlyMap<string, string>
  /** Environment the values came from; `null` until the first resolve. */
  environment: string | null
  /** Session the server derived from the pane; `null` until the first resolve. */
  sessionId: number | null
  error: Error | null
}

interface Entry {
  snapshot: PaneVariablesSnapshot
  listeners: Set<() => void>
  /** Bumped per request so a slow earlier response can never overwrite a newer one. */
  requestId: number
}

const EMPTY_VARIABLES: ReadonlyMap<string, string> = new Map()

const IDLE: PaneVariablesSnapshot = {
  status: 'idle',
  variables: EMPTY_VARIABLES,
  environment: null,
  sessionId: null,
  error: null,
}

const entries = new Map<number, Entry>()
let transport: PaneVariableTransport | null = null

function entryFor(paneId: number): Entry {
  const existing = entries.get(paneId)
  if (existing) return existing
  const entry: Entry = { snapshot: IDLE, listeners: new Set(), requestId: 0 }
  entries.set(paneId, entry)
  return entry
}

function publish(entry: Entry, snapshot: PaneVariablesSnapshot): void {
  if (entry.snapshot === snapshot) return
  entry.snapshot = snapshot
  for (const listener of entry.listeners) listener()
}

interface ResolvedVariablesResponse {
  session_id?: unknown
  environment?: unknown
  variables?: unknown
}

async function resolve(paneId: number): Promise<PaneVariablesSnapshot> {
  if (!transport?.serverUrl) throw new Error('variable resolve: no server connected')
  const res = await fetch(`${transport.serverUrl}/api/variable/resolve?pane=${paneId}`, {
    headers: transport.authHeaders(),
  })
  if (!res.ok) throw new Error(`variable resolve ${res.status}`)
  const data = (await res.json())?.data as ResolvedVariablesResponse | undefined
  const variables = new Map<string, string>()
  if (data?.variables && typeof data.variables === 'object') {
    for (const [key, value] of Object.entries(data.variables as Record<string, unknown>)) {
      if (typeof value === 'string') variables.set(key, value)
    }
  }
  return {
    status: 'ready',
    variables,
    environment: typeof data?.environment === 'string' ? data.environment : null,
    sessionId: typeof data?.session_id === 'number' ? data.session_id : null,
    error: null,
  }
}

/**
 * Re-resolve one pane. The returned promise always settles with a snapshot —
 * a failed resolve reports itself through `status: 'error'` rather than
 * rejecting, so an un-awaited refresh cannot become an unhandled rejection.
 */
function load(paneId: number, entry: Entry): Promise<PaneVariablesSnapshot> {
  const requestId = ++entry.requestId
  publish(entry, { ...entry.snapshot, status: 'loading', error: null })
  return resolve(paneId).then(
    (snapshot) => {
      if (entries.get(paneId) === entry && requestId === entry.requestId) publish(entry, snapshot)
      return snapshot
    },
    (err: unknown) => {
      const error = err instanceof Error ? err : new Error(String(err))
      const snapshot: PaneVariablesSnapshot = { ...entry.snapshot, status: 'error', error }
      if (entries.get(paneId) === entry && requestId === entry.requestId) publish(entry, snapshot)
      return snapshot
    },
  )
}

// ── Pane-facing API ────────────────────────────────────────────────────────

/** The last resolved variables for a pane, without triggering a resolve. */
export function getPaneVariables(paneId: number): PaneVariablesSnapshot {
  return entries.get(paneId)?.snapshot ?? IDLE
}

/** Resolve a pane's variables now. */
export function refreshPaneVariables(paneId: number): Promise<PaneVariablesSnapshot> {
  return load(paneId, entryFor(paneId))
}

/**
 * Observe a pane's variables outside React (e.g. a CodeMirror state field).
 * Resolves on subscribe and on every host invalidation; the entry is dropped
 * when the last listener unsubscribes.
 */
export function subscribePaneVariables(paneId: number, listener: () => void): () => void {
  const entry = entryFor(paneId)
  entry.listeners.add(listener)
  if (entry.snapshot.status === 'idle') void load(paneId, entry)
  return () => {
    entry.listeners.delete(listener)
    if (entry.listeners.size === 0) entries.delete(paneId)
  }
}

export interface UsePaneVariablesOptions {
  /** Skip resolving entirely — e.g. a pane whose session is not on screen. */
  enabled?: boolean
}

export interface UsePaneVariablesResult extends PaneVariablesSnapshot {
  isLoading: boolean
  /** Resolve now; settles with the snapshot the server just returned. */
  refresh: () => Promise<PaneVariablesSnapshot>
}

/** Every variable of a pane's session, kept current across value and environment changes. */
export function usePaneVariables(
  paneId: number,
  options?: UsePaneVariablesOptions,
): UsePaneVariablesResult {
  const enabled = options?.enabled ?? true
  const subscribe = useCallback(
    (listener: () => void) => (enabled ? subscribePaneVariables(paneId, listener) : () => {}),
    [paneId, enabled],
  )
  const getSnapshot = useCallback(() => getPaneVariables(paneId), [paneId])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const refresh = useCallback(() => refreshPaneVariables(paneId), [paneId])
  return { ...snapshot, isLoading: snapshot.status === 'loading', refresh }
}

export interface UsePaneVariableOptions extends UsePaneVariablesOptions {
  /** Returned while unresolved and when the key has no value in this environment. */
  fallback?: string
}

export interface UsePaneVariableResult {
  value: string | undefined
  environment: string | null
  isLoading: boolean
  error: Error | null
  /** Resolve now; settles with this variable's latest value. */
  refresh: () => Promise<string | undefined>
}

/** One variable of a pane's session, kept current across value and environment changes. */
export function usePaneVariable(
  paneId: number,
  key: string,
  options?: UsePaneVariableOptions,
): UsePaneVariableResult {
  const { variables, environment, status, error, refresh: refreshAll } = usePaneVariables(paneId, options)
  const fallback = options?.fallback
  const refresh = useCallback(
    async () => (await refreshAll()).variables.get(key) ?? fallback,
    [refreshAll, key, fallback],
  )
  return {
    value: variables.get(key) ?? fallback,
    environment,
    isLoading: status === 'loading',
    error,
    refresh,
  }
}

// ── Host-facing API ────────────────────────────────────────────────────────

/**
 * Point panes at the focused server. A different server answers with different
 * values, so every cached entry is dropped and what is still on screen
 * re-resolves.
 */
export function setPaneVariableTransport(next: PaneVariableTransport | null): void {
  const changed = transport?.serverUrl !== next?.serverUrl
  transport = next
  if (!changed) return
  for (const [paneId, entry] of [...entries]) {
    if (entry.listeners.size === 0) {
      entries.delete(paneId)
      continue
    }
    // Invalidate responses still in flight from the previous server.
    entry.requestId += 1
    publish(entry, IDLE)
    void load(paneId, entry)
  }
}

export interface PaneVariableInvalidation {
  /** Only refresh panes resolved from this session. Omit to refresh every pane. */
  sessionId?: number
  /** Only refresh this pane. */
  paneId?: number
}

/**
 * Tell panes their variables may have changed. The host calls this from the
 * server's `variable_*` and `environment_*` events; panes re-resolve
 * themselves, so no value travels through this path.
 */
export function invalidatePaneVariables(scope: PaneVariableInvalidation = {}): void {
  for (const [paneId, entry] of [...entries]) {
    if (scope.paneId != null && scope.paneId !== paneId) continue
    // An entry that has not resolved yet has no session to compare against, so
    // it refreshes rather than risking a stale value.
    if (
      scope.sessionId != null &&
      entry.snapshot.sessionId != null &&
      entry.snapshot.sessionId !== scope.sessionId
    ) continue
    void load(paneId, entry)
  }
}
