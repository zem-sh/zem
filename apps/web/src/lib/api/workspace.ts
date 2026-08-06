import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { WorkspaceUser } from './types'

export const workspaceApi = {
  list: async () => {
    const res = await apiFetch<{ data: { items: any[] } }>('/api/workspace')
    return res.data.items
  },

  get: async (id: number) => {
    const res = await apiFetch<{ data: any }>(`/api/workspace/${id}`)
    return res.data
  },

  setFocus: async (id: number, focus: {
    focused_project_id?: number | null;
    focused_tab_id?: number | null;
    focused_pane_id?: number | null;
  }) => {
    await apiPut(`/api/workspace/${id}/focus`, focus)
  },

  create: async (name: string, baseDirectory?: string | null) => {
    const res = await apiPost<{ data: any }>('/api/workspace', { name, base_directory: baseDirectory || null })
    return res.data
  },

  clone: async (id: number) => {
    const res = await apiPost<{ data: { id: number } }>(`/api/workspace/${id}/clone`, {})
    return res.data.id
  },

  delete: async (id: number) => {
    await apiDelete(`/api/workspace/${id}`)
  },

  rename: async (id: number, name: string) => {
    await apiPut(`/api/workspace/${id}/rename`, { name })
  },

  setBaseDirectory: async (id: number, baseDirectory: string | null) => {
    await apiPut(`/api/workspace/${id}/base-directory`, { base_directory: baseDirectory })
  },

  lock: async (id: number) => {
    await apiPost(`/api/workspace/${id}/lock`)
  },

  unlock: async (id: number) => {
    await apiPost(`/api/workspace/${id}/unlock`)
  },

  listUsers: async (id: number) => {
    const res = await apiFetch<{ data: { items: WorkspaceUser[] } }>(`/api/workspace/${id}/users`)
    return res.data.items
  },

  addUser: async (id: number, userId: string, role: string) => {
    await apiPost(`/api/workspace/${id}/users`, { user_id: userId, role })
  },

  removeUser: async (id: number, userId: string) => {
    await apiDelete(`/api/workspace/${id}/users/${userId}`)
  },
}
