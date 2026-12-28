import { apiFetch, apiPost, apiPut, apiDelete, WsConnection } from '../api-client'
import type { AdminUser } from './types'
import type { AccessDevice, AccessTailnetIdentity, AccessPairingCode, AccessRemoteStatus } from './types'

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

  getDefaultLayout: async () => {
    const res = await apiFetch<{ data: { layout_type: string; available: boolean } }>('/api/admin/default-layout')
    return res.data
  },

  setDefaultLayout: async (layoutType: string) => {
    const res = await apiPost<{ data: { layout_type: string } }>('/api/admin/default-layout', { layout_type: layoutType })
    return res.data.layout_type
  },

  // ── Access: devices, pairing codes, tailnet approvals, remote ────────────
  //
  // These replace the old "read the UUID out of the users table and paste it
  // into the client" flow. A device gets a revocable token by redeeming a code;
  // a tailnet login is approved by name.

  listDevices: async () => {
    const res = await apiFetch<{ data: { items: AccessDevice[] } }>('/api/admin/tokens')
    return res.data.items
  },

  createDeviceToken: async (label: string, ttlMinutes?: number) => {
    const res = await apiPost<{
      data: { token: string; id: string; label: string; hint: string; expires_at?: string }
    }>('/api/admin/tokens', { label, ttl_minutes: ttlMinutes })
    return res.data
  },

  revokeDevice: async (id: string) => {
    await apiDelete(`/api/admin/tokens/${id}`)
  },

  listPairingCodes: async () => {
    const res = await apiFetch<{ data: { items: AccessPairingCode[] } }>('/api/admin/pairing-codes')
    return res.data.items
  },

  createPairingCode: async (note?: string, ttlMinutes?: number) => {
    const res = await apiPost<{ data: { code: string; id: string; expires_at: string } }>(
      '/api/admin/pairing-codes',
      { note, ttl_minutes: ttlMinutes },
    )
    return res.data
  },

  revokePairingCode: async (id: string) => {
    await apiDelete(`/api/admin/pairing-codes/${id}`)
  },

  listTailnetIdentities: async () => {
    const res = await apiFetch<{ data: { items: AccessTailnetIdentity[] } }>('/api/admin/tailnet')
    return res.data.items
  },

  approveTailnetLogin: async (login: string, userUuid?: string) => {
    const res = await apiPost<{ data: AdminUser }>('/api/admin/tailnet/approve', {
      login,
      user_uuid: userUuid,
    })
    return res.data
  },

  denyTailnetLogin: async (login: string) => {
    await apiFetch('/api/admin/tailnet', {
      method: 'DELETE',
      body: JSON.stringify({ login }),
    })
  },

  remoteStatus: async () => {
    const res = await apiFetch<{ data: AccessRemoteStatus }>('/api/admin/remote')
    return res.data
  },

  remoteEnable: async () => {
    const res = await apiPost<{
      data: { status: AccessRemoteStatus; pairing_code: string; code_expires_at: string }
    }>('/api/admin/remote/enable', {})
    return res.data
  },

  remoteDisable: async () => {
    await apiPost('/api/admin/remote/disable', {})
  },

  whoami: async () => {
    const res = await apiFetch<{
      data: { uuid: string; username: string; role: string; transport: string; revocable: boolean }
    }>('/api/auth/whoami')
    return res.data
  },
}
