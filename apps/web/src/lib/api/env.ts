import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Variable, Environment, Session } from './types'

export const envApi = {
  list: async (sessionId: number, environment?: string) => {
    const params = new URLSearchParams({ pid: sessionId.toString() })
    if (environment) params.set('environment', environment)
    const res = await apiFetch<{ data: { items: Variable[] } }>(`/api/variable?${params}`)
    return res.data.items
  },

  get: async (sessionId: number, key: string, environment?: string) => {
    const params = new URLSearchParams({ pid: sessionId.toString(), key })
    if (environment) params.set('environment', environment)
    const res = await apiFetch<{ data: Variable }>(`/api/variable?${params}`)
    return res.data
  },

  set: async (sessionId: number, key: string, value: string, environment: string = 'development') =>
    apiPut('/api/variable', { session_id: sessionId, key, value, environment }),

  remove: async (sessionId: number, key: string, environment?: string) => {
    const params = new URLSearchParams({ pid: sessionId.toString(), key })
    if (environment) params.set('environment', environment)
    await apiDelete(`/api/variable?${params}`)
  },
}

export const environmentApi = {
  list: async (sessionId: number) => {
    const res = await apiFetch<{ data: { items: Environment[] } }>(`/api/environment?pid=${sessionId}`)
    return res.data.items
  },

  create: async (sessionId: number, name: string) => {
    const res = await apiPost<{ data: Environment }>(`/api/environment?pid=${sessionId}`, { name })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/environment/${id}`),

  getActive: async (sessionId: number) => {
    const res = await apiFetch<{ data: Session }>(`/api/session/${sessionId}`)
    return { sessionId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },

  setActive: async (sessionId: number, environmentId: number) => {
    const res = await apiPut<{ data: Session }>(`/api/session/${sessionId}`, { active_environment_id: environmentId })
    return { sessionId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },
}
