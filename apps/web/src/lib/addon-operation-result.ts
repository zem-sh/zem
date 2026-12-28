export const LARGE_RESULT_PREVIEW_LIMIT = 20_000

export interface SessionResultAction {
  sessionId: number
  name?: string
}

export function formatAddonOperationResult(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function isAddonOperationResultEmpty(value: unknown): boolean {
  if (value == null || value === '') return true
  if (Array.isArray(value)) return false
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length === 0
  return false
}

export function getSessionResultAction(value: unknown): SessionResultAction | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const session = record.session
  if (session && typeof session === 'object' && !Array.isArray(session)) {
    const sessionRecord = session as Record<string, unknown>
    if (typeof sessionRecord.id === 'number') {
      return {
        sessionId: sessionRecord.id,
        name: typeof sessionRecord.name === 'string' ? sessionRecord.name : undefined,
      }
    }
  }
  if (typeof record.session_id === 'number') {
    return { sessionId: record.session_id }
  }
  return null
}

export interface AddonResultAction {
  label: string
  description?: string
  /** Add-on operation name to run when the action row is clicked. */
  operation: string
  kind?: 'query' | 'mutation'
  params?: Record<string, unknown>
}

/**
 * Optional clickable actions returned by add-on operations under `actions`.
 * Each item names another operation of the same add-on to run with its params.
 */
export function getResultActions(value: unknown): AddonResultAction[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const raw = (value as Record<string, unknown>).actions
  if (!Array.isArray(raw)) return []
  const actions: AddonResultAction[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (typeof record.operation !== 'string' || !record.operation.trim()) continue
    const label =
      typeof record.label === 'string' && record.label.trim()
        ? record.label
        : record.operation
    const description =
      typeof record.description === 'string' && record.description
        ? record.description
        : undefined
    const kind =
      record.kind === 'query' || record.kind === 'mutation' ? record.kind : undefined
    const params =
      record.params && typeof record.params === 'object' && !Array.isArray(record.params)
        ? (record.params as Record<string, unknown>)
        : undefined
    actions.push({ label, description, operation: record.operation, kind, params })
  }
  return actions
}
