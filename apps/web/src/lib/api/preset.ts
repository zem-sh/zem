import { apiFetch, apiPost, apiDelete } from '../api-client'

export const presetApi = {
  list: async () => {
    const res = await apiFetch<{ data: string[] }>('/api/preset')
    return res.data
  },

  load: async (name: string) => {
    const res = await apiPost<{ data: { workspace_id: number } }>('/api/preset/load', { name })
    return res.data
  },

  create: async (name: string, content: string) => {
    const res = await apiPost<{ data: { created: boolean; name: string } }>('/api/preset', { name, content })
    return res.data
  },

  save: async (name: string, kind: string, ids: number[]) => {
    const res = await apiPost<{ data: { created: boolean; name: string } }>('/api/preset/save', { name, kind, ids })
    return res.data
  },

  delete: async (name: string) => {
    await apiDelete(`/api/preset/${name}`)
  },
}
