import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Session } from './types'

export const sessionApi = {
  list: async (serverId?: string) => {
    const res = await apiFetch<{ data: { items: Session[] } }>('/api/session', undefined, serverId)
    return res.data.items
  },

  get: async (id: number) => {
    const res = await apiFetch<{ data: Session }>(`/api/session/${id}`)
    return res.data
  },

  create: async (name: string, cwd?: string, icon?: string, color?: string) => {
    const res = await apiPost<{ data: Session }>('/api/session', { name, cwd, icon, color })
    return res.data
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/session/${id}/clone`, {})
    return res.data.id
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number, color?: string, defaultLayoutType?: string) => {
    const res = await apiPut<{ data: Session }>(`/api/session/${id}`, {
      name, cwd, icon, pinned, active_environment_id: activeEnvironment, color,
      default_layout_type: defaultLayoutType,
    })
    return res.data
  },

  /** Remember which tab this session has focused (restored on session switch). */
  setFocusedTab: async (id: number, tabId: number) => {
    await apiPut(`/api/session/${id}/focused-tab`, { tab_id: tabId })
  },

  /** Persist this session as the focused one (server-side, restored on load). */
  setFocus: async (id: number) => {
    await apiPut(`/api/session/${id}/focus`, {})
  },

  /** The session a client had focused when it last saved (null if none). */
  getFocus: async () => {
    const res = await apiFetch<{ data: { focused_session_id: number | null } }>('/api/session/focus')
    return res.data.focused_session_id
  },

  delete: (id: number) =>
    apiDelete(`/api/session/${id}`),
}
