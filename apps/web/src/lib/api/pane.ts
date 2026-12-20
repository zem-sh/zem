import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Pane, PaneMeta } from './types'

export const paneApi = {
  listByTab: async (tabId: number) => {
    const res = await apiFetch<{ data: { items: PaneMeta[] } }>(`/api/pane?tid=${tabId}`)
    return res.data.items
  },

  listBySession: async (sessionId: number) => {
    const res = await apiFetch<{ data: { items: PaneMeta[] } }>(`/api/pane?pid=${sessionId}`)
    return res.data.items
  },

  get: async (id: number) => {
    const res = await apiFetch<{ data: Pane }>(`/api/pane/${id}`)
    return res.data
  },

  getExtra: async (id: number) => {
    const res = await apiFetch<{ data: any }>(`/api/pane/${id}/extra`)
    return res.data
  },

  getStatus: async (id: number) => {
    const res = await apiFetch<{ data: string }>(`/api/pane/${id}/status`)
    return res.data
  },

  getCollections: async (id: number) => {
    const res = await apiFetch<{ data: string[] }>(`/api/pane/${id}/collections`)
    return res.data
  },

  setCollections: async (id: number, collections: string[]) => {
    await apiPut(`/api/pane/${id}/collections`, { collections })
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/pane/${id}/clone`, {})
    return res.data.id
  },

  update: async (id: number, args?: { name?: string; cwd?: string; icon?: string; temp_icon?: string; status?: string; pinned?: boolean }) => {
    const res = await apiPut<{ data: Pane }>(`/api/pane/${id}`, {
      name: args?.name, cwd: args?.cwd, icon: args?.icon, temp_icon: args?.temp_icon, status: args?.status, pinned: args?.pinned,
    })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/pane/${id}`),
}
