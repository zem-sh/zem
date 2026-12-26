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
