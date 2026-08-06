import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Pane, PaneMeta } from './types'

export const paneApi = {
  listByTab: async (tabId: number) => {
    const res = await apiFetch<{ data: { items: PaneMeta[] } }>(`/api/pane?tid=${tabId}`)
    return res.data.items
  },

  listByProject: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: PaneMeta[] } }>(`/api/pane?pid=${projectId}`)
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

  create: async (args: {
    tabId: number; kind: string; name: string; cwd?: string; icon?: string;
    description?: string; width: number; height: number; position: number;
    columnIdx: number; rowIdx: number; extra?: string;
  }) => {
    const res = await apiPost<{ data: Pane }>('/api/pane', {
      tab_id: args.tabId, kind: args.kind, name: args.name, cwd: args.cwd,
      icon: args.icon, description: args.description, width: args.width,
      height: args.height, position: args.position, column_idx: args.columnIdx,
      row_idx: args.rowIdx, extra: args.extra,
    })
    return res.data
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/pane/${id}/clone`, {})
    return res.data.id
  },

  update: async (id: number, args?: { name?: string; cwd?: string; icon?: string; status?: string; width?: number; height?: number; columnIdx?: number; rowIdx?: number; position?: number; pinned?: boolean }) => {
    const res = await apiPut<{ data: Pane }>(`/api/pane/${id}`, {
      name: args?.name, cwd: args?.cwd, icon: args?.icon, status: args?.status, width: args?.width,
      height: args?.height, column_idx: args?.columnIdx, row_idx: args?.rowIdx,
      position: args?.position, pinned: args?.pinned,
    })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/pane/${id}`),
}
