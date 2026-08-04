import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { AddonMeta, AddonInfo, AddonManifest, ActionPosition, ActionPositionGroup, EffectiveActionPosition, EffectiveActionPositionGroup, ActionWorkspaceOverride, AddonCollectionSetting, EffectiveAddonCollection, AddonCollectionOverride } from './types'

export const addonApi = {
  listInstalled: async () => {
    const res = await apiFetch<{ data: AddonMeta[] }>('/api/addon')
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

  getAction: async (addonId: string, actionId: string, workspaceId?: number) => {
    const qs = workspaceId ? `?workspace_id=${workspaceId}` : ''
    const res = await apiFetch<{ data: any }>(`/api/addon/${addonId}/actions/${actionId}${qs}`)
    return res.data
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

  getEffectivePositions: async (workspaceId: number) => {
    const res = await apiFetch<{ data: EffectiveActionPositionGroup[] }>(`/api/addon/actions/positions/${workspaceId}`)
    return res.data
  },

  getEffectivePositionsFlat: async (workspaceId: number) => {
    const groups = await actionApi.getEffectivePositions(workspaceId)
    return groups.flatMap(g => g.actions)
  },

  updateWorkspaceOverrides: async (workspaceId: number, overrides: ActionWorkspaceOverride[]) => {
    await apiPut(`/api/addon/actions/positions/${workspaceId}/overrides`, { overrides })
  },
}

export const addonCollectionApi = {
  getGlobalSettings: async () => {
    const res = await apiFetch<{ data: AddonCollectionSetting[] }>('/api/addon/collection-settings')
    return res.data
  },

  updateGlobalSettings: async (settings: AddonCollectionSetting[]) => {
    await apiPut('/api/addon/collection-settings', { settings })
  },

  getEffectiveSettings: async (workspaceId: number) => {
    const res = await apiFetch<{ data: EffectiveAddonCollection[] }>(`/api/addon/collection-settings/${workspaceId}`)
    return res.data
  },

  updateWorkspaceOverrides: async (workspaceId: number, overrides: AddonCollectionOverride[]) => {
    await apiPut(`/api/addon/collection-settings/${workspaceId}/overrides`, { overrides })
  },
}
