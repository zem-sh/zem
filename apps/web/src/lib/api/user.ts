import { apiFetch, apiPost } from '../api-client'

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

  setFocus: async (focus: {
    focusedProjectId?: number;
    focusedTabId?: number;
    focusedPaneId?: number;
  }) => {
    await apiPost('/api/user/focus', {
      focused_project_id: focus.focusedProjectId,
      focused_tab_id: focus.focusedTabId,
      focused_pane_id: focus.focusedPaneId,
    })
  },
}
