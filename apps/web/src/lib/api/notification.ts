import { apiFetch, apiPut, apiDelete } from '../api-client'
import type { Notification } from './types'

export const notificationApi = {
  list: async (opts?: { scope_type?: string; scope_id?: number; for_user?: string; unread_only?: boolean }) => {
    const params = new URLSearchParams()
    if (opts?.scope_type) params.set('scope_type', opts.scope_type)
    if (opts?.scope_id != null) params.set('scope_id', opts.scope_id.toString())
    if (opts?.for_user) params.set('for_user', opts.for_user)
    if (opts?.unread_only != null) params.set('unread_only', opts.unread_only.toString())
    const qs = params.toString()
    const res = await apiFetch<{ data: { items: Notification[] } }>(`/api/notification${qs ? `?${qs}` : ''}`)
    return res.data.items
  },

  markRead: async (id: number) => {
    await apiPut(`/api/notification/${id}/read`, {})
  },

  markAllRead: async () => {
    await apiPut('/api/notification/read-all', {})
  },

  remove: async (id: number) => {
    await apiDelete(`/api/notification/${id}`)
  },
}
