import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { Project } from './types'

export const projectApi = {
  list: async (workspaceId?: number) => {
    const params = workspaceId ? `?workspace_id=${workspaceId}` : ''
    const res = await apiFetch<{ data: { items: Project[] } }>(`/api/project${params}`)
    return res.data.items
  },

  get: async (id: number) => {
    const res = await apiFetch<{ data: Project }>(`/api/project/${id}`)
    return res.data
  },

  create: async (name: string, workspaceId?: number, cwd?: string, icon?: string, color?: string) => {
    const res = await apiPost<{ data: Project }>('/api/project', { name, workspace_id: workspaceId, cwd, icon, color })
    return res.data
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/project/${id}/clone`, {})
    return res.data.id
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number, color?: string) => {
    const res = await apiPut<{ data: Project }>(`/api/project/${id}`, {
      name, cwd, icon, pinned, active_environment_id: activeEnvironment, color,
    })
    return res.data
  },

  /** Remember which tab this project has focused (restored on project switch). */
  setFocusedTab: async (id: number, tabId: number) => {
    await apiPut(`/api/project/${id}/focused-tab`, { tab_id: tabId })
  },

  delete: (id: number) =>
    apiDelete(`/api/project/${id}`),
}
