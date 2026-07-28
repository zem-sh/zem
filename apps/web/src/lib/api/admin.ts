import { apiFetch, apiPost, apiPut, apiDelete, WsConnection } from '../api-client'
import type { AdminUser } from './types'

export const adminApi = {
  listUsers: async () => {
    const res = await apiFetch<{ data: { items: AdminUser[] } }>('/api/admin/users')
    return res.data.items
  },

  addUser: async (username: string, role: string = 'user') => {
    const res = await apiPost<{ data: AdminUser }>('/api/admin/users', { username, role })
    return res.data
  },

  removeUser: async (identifier: string) => {
    await apiDelete(`/api/admin/users/${identifier}`)
  },

  getServerInfo: async () => {
    const res = await apiFetch<{ data: { version: string; uptime: string; data_dir: string; platform: string; pid: number; address: string; base_directory?: string } }>('/api/admin/server-info')
    return res.data
  },

  setBaseDirectory: async (baseDirectory: string | null) => {
    const res = await apiPut<{ data: { ok: boolean } }>('/api/admin/base-directory', { base_directory: baseDirectory })
    return res.data
  },

  streamLogs: () => {
    return new WsConnection('/api/admin/ws/logs')
  },

  getLogLevel: async () => {
    const res = await apiFetch<{ data: { level: string } }>('/api/admin/log-level')
    return res.data.level
  },

  setLogLevel: async (level: string) => {
    const res = await apiPost<{ data: { level: string } }>('/api/admin/log-level', { level })
    return res.data.level
  },
}
