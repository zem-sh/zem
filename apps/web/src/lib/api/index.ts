// ─── Types (re-export everything from types) ──────────────────────────────────
export * from './types'

// ─── Domain APIs ──────────────────────────────────────────────────────────────
export { sessionApi } from './session'
export { tabApi } from './tab'
export { paneApi } from './pane'
export { envApi, environmentApi } from './env'
export { tasksApi } from './tasks'
export { userApi } from './user'
export { addonApi, statusApi } from './addon'
export { collectionApi } from './collection'
export { presetApi } from './preset'
export { notificationApi } from './notification'
export { adminApi } from './admin'
export { layoutApi } from './layout'
export {
  queryApi,
  mutationApi,
  addonQuery,
  addonMutation,
  runAddonOperation,
  resolveAddonOperationTarget,
  canInvokeAddonOperation,
  AddonOperationError,
} from './operation'

// ─── Utilities ────────────────────────────────────────────────────────────────
export { WsConnection, requestWsToken, decodeJson, encodeJson } from '../api-client'

export function timeAgo(dateStr: string): string {
  if (!dateStr) return '-'
  try {
    const date = new Date(dateStr)
    if (isNaN(date.getTime())) return '-'
    const now = new Date()
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000)

    if (seconds < 0) return 'just now'
    if (seconds < 60) return 'just now'
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`
    return `${Math.floor(seconds / 604800)}w ago`
  } catch {
    return '-'
  }
}
