import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Tab } from './types'

export const tabApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: Tab[] } }>(`/api/tab?pid=${projectId}`)
    return res.data.items
  },

  create: async (projectId: number, name: string, icon?: string) => {
    const res = await apiPost<{ data: Tab }>('/api/tab', { project_id: projectId, name, icon })
    return res.data
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/tab/${id}/clone`, {})
    return res.data.id
  },

  update: async (id: number, name?: string, icon?: string, position?: number, pinned?: boolean) => {
    const res = await apiPut<{ data: Tab }>(`/api/tab/${id}`, { name, icon, position, pinned })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/tab/${id}`),
}
