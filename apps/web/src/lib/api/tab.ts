import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Tab } from './types'

export const tabApi = {
  list: async (sessionId: number) => {
    const res = await apiFetch<{ data: { items: Tab[] } }>(`/api/tab?pid=${sessionId}`)
    return res.data.items
  },

  create: async (sessionId: number, name: string, icon?: string) => {
    const res = await apiPost<{ data: Tab }>('/api/tab', { session_id: sessionId, name, icon })
    return res.data
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/tab/${id}/clone`, {})
    return res.data.id
  },

  update: async (id: number, name?: string, icon?: string, position?: number, pinned?: boolean, layoutType?: string) => {
    const res = await apiPut<{ data: Tab }>(`/api/tab/${id}`, { name, icon, position, pinned, layout_type: layoutType })
    return res.data
  },

  /** Remember which pane this tab has focused (restored on tab switch). */
  setFocusedPane: async (id: number, paneId: number) => {
    await apiPut(`/api/tab/${id}/focused-pane`, { pane_id: paneId })
  },

  delete: (id: number) =>
    apiDelete(`/api/tab/${id}`),
}
