import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { AddonMeta, AddonInfo, AddonManifest, AddonReloadReport, ActionPosition, ActionPositionGroup, EffectiveActionPosition, EffectiveActionPositionGroup } from './types'

export const addonApi = {
  listInstalled: async (serverId?: string) => {
    const res = await apiFetch<{ data: AddonMeta[] }>('/api/addon', undefined, serverId)
    return res.data
  },

  getById: async (addonId: string) => {
    const res = await apiFetch<{ data: AddonInfo }>(`/api/addon/${addonId}`)
    return res.data
  },

  getManifest: async (addonId: string) => {
    const res = await apiFetch<{ data: AddonManifest }>(`/api/addon/${addonId}/manifest`)
    return res.data
  },

  getActions: async (addonId: string) => {
    const res = await apiFetch<{ data: any[] }>(`/api/addon/${addonId}/actions`)
    return res.data
  },

  getAction: async (addonId: string, actionId: string) => {
    const res = await apiFetch<{ data: any }>(`/api/addon/${addonId}/actions/${actionId}`)
    return res.data
  },

  execute: async (addonId: string, actionId: string, params: Record<string, unknown> = {}) => {
    const { useLayoutStore } = await import('@/store/layout-store')
    const state = useLayoutStore.getState()
    const focusedSession = state.sessions[state.focusedWs]
    const target =
      state.focusedPaneId != null
        ? { scope: 'pane', pane_id: state.focusedPaneId }
        : focusedSession
          ? { scope: 'session', session_id: focusedSession.id }
          : { scope: 'server' }
    const res = await apiPost<{ data: any }>(`/api/addon/${addonId}/actions/${actionId}/execute`, {
      params: JSON.stringify(params),
      target,
    })
    const data = res.data
    return {
      success: !data?.error,
      data,
      error: data?.error,
    }
  },

  getAllActions: async () => {
    const res = await apiFetch<{ data: Record<string, any[]> }>('/api/addon/actions')
    return res.data
  },

  install: async (source: string) => {
    const res = await apiPost<{ data: AddonInfo }>('/api/addon/install', { source })
    return res.data
  },

  uninstall: async (addonId: string) => {
    await apiDelete(`/api/addon/${addonId}`)
  },

  update: async (addonId: string) => {
    const res = await apiPost<{ data: AddonInfo }>(`/api/addon/${addonId}/update`, {})
    return res.data
  },

  /**
   * Rescan the server's addon directory: restart addons whose files changed,
   * load newly added directories and unload removed ones. No server restart.
   */
  reload: async () => {
    const res = await apiPost<{ data: AddonReloadReport }>('/api/addon/reload', {})
    return res.data
  },

  getSettings: async (addonId: string) => {
    const res = await apiFetch<{ data: Record<string, any> }>(`/api/addon/${addonId}/settings`)
    return res.data
  },

  updateSettings: async (addonId: string, settings: Record<string, any>) => {
    await apiPut(`/api/addon/${addonId}/settings`, { settings })
  },
}

export const actionApi = {
  getPositions: async () => {
    const res = await apiFetch<{ data: ActionPositionGroup[] }>('/api/addon/actions/positions')
    return res.data
  },

  getPositionsFlat: async () => {
    const groups = await actionApi.getPositions()
    return groups.flatMap(g => g.actions)
  },

  updatePositions: async (positions: ActionPosition[]) => {
    await apiPut('/api/addon/actions/positions', { positions })
  },

  getEffectivePositions: async () => {
    const res = await apiFetch<{ data: EffectiveActionPositionGroup[] }>('/api/addon/actions/positions/effective')
    return res.data
  },

  getEffectivePositionsFlat: async () => {
    const groups = await actionApi.getEffectivePositions()
    return groups.flatMap(g => g.actions)
  },
}
