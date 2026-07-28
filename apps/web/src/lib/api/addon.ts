import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { AddonMeta, AddonInfo, AddonManifest, AddonUiSetting, EffectiveAddonUiItem, AddonWorkspaceOverride, AddonCollectionSetting, EffectiveAddonCollection, AddonCollectionOverride } from './types'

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

  getStatuses: async (addonId: string) => {
    const res = await apiFetch<{ data: any[] }>(`/api/addon/${addonId}/statuses`)
    return res.data
  },

  getStatus: async (addonId: string, statusId: string) => {
    const res = await apiFetch<{ data: any }>(`/api/addon/${addonId}/statuses/${statusId}`)
    return res.data
  },

  getAllStatuses: async () => {
    const res = await apiFetch<{ data: Record<string, any[]> }>('/api/addon/statuses')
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

export const addonUiApi = {
  getGlobalSettings: async () => {
    const res = await apiFetch<{ data: AddonUiSetting[] }>('/api/addon/ui-settings')
    return res.data
  },

  updateGlobalSettings: async (settings: AddonUiSetting[]) => {
    await apiPut('/api/addon/ui-settings', { settings })
  },

  getEffectiveSettings: async (workspaceId: number) => {
    const res = await apiFetch<{ data: EffectiveAddonUiItem[] }>(`/api/addon/ui-settings/${workspaceId}`)
    return res.data
  },

  updateWorkspaceOverrides: async (workspaceId: number, overrides: AddonWorkspaceOverride[]) => {
    await apiPut(`/api/addon/ui-settings/${workspaceId}/overrides`, { overrides })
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
