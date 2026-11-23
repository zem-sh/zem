import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Collection, CollectionRule } from './types'

export const collectionApi = {
  list: async (serverId?: string) => {
    const res = await apiFetch<{ data: Collection[] }>('/api/collection', undefined, serverId)
    return res.data
  },

  create: async (name: string) => {
    const res = await apiPost<{ data: Collection }>('/api/collection', { name })
    return res.data
  },

  update: async (id: string, body: { name?: string; enabled?: boolean }) => {
    await apiPut(`/api/collection/${id}`, body)
  },

  remove: async (id: string) => {
    await apiDelete(`/api/collection/${id}`)
  },

  getRules: async (id: string) => {
    const res = await apiFetch<{ data: CollectionRule[] }>(`/api/collection/${id}/rules`)
    return res.data
  },

  updateRules: async (id: string, rules: CollectionRule[]) => {
    await apiPut(`/api/collection/${id}/rules`, {
      rules: rules.map(r => ({ addon_id: r.addon_id, match_key: r.match_key, match_value: r.match_value })),
    })
  },
}
