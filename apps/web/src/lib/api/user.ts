import { apiFetch } from '../api-client'

export const userApi = {
  getUserInfo: async () => {
    try {
      const res = await apiFetch<{ data: { uuid: string; username: string; role: string } }>('/api/user/info')
      return {
        uuid: res.data.uuid,
        username: res.data.username,
        role: res.data.role,
      }
    } catch {
      return null
    }
  },
}
