import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Variable, Environment, Project } from './types'

export const envApi = {
  list: async (projectId: number, environment?: string) => {
    const params = new URLSearchParams({ pid: projectId.toString() })
    if (environment) params.set('environment', environment)
    const res = await apiFetch<{ data: { items: Variable[] } }>(`/api/variable?${params}`)
    return res.data.items
  },

  get: async (projectId: number, key: string, environment?: string) => {
    const params = new URLSearchParams({ pid: projectId.toString(), key })
    if (environment) params.set('environment', environment)
    const res = await apiFetch<{ data: Variable }>(`/api/variable?${params}`)
    return res.data
  },

  set: async (projectId: number, key: string, value: string, environment: string = 'development') =>
    apiPut('/api/variable', { project_id: projectId, key, value, environment }),

  remove: async (projectId: number, key: string, environment?: string) => {
    const params = new URLSearchParams({ pid: projectId.toString(), key })
    if (environment) params.set('environment', environment)
    await apiDelete(`/api/variable?${params}`)
  },
}

export const environmentApi = {
  list: async (projectId: number) => {
    const res = await apiFetch<{ data: { items: Environment[] } }>(`/api/environment?pid=${projectId}`)
    return res.data.items
  },

  create: async (projectId: number, name: string) => {
    const res = await apiPost<{ data: Environment }>(`/api/environment?pid=${projectId}`, { name })
    return res.data
  },

  delete: (id: number) =>
    apiDelete(`/api/environment/${id}`),

  getActive: async (projectId: number) => {
    const res = await apiFetch<{ data: Project }>(`/api/project/${projectId}`)
    return { projectId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },

  setActive: async (projectId: number, environmentId: number) => {
    const res = await apiPut<{ data: Project }>(`/api/project/${projectId}`, { active_environment_id: environmentId })
    return { projectId: res.data.id, activeEnvironmentId: res.data.active_environment_id }
  },
}
