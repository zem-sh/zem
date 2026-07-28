import { useState, useEffect } from 'react'
import { addonCollectionApi, addonApi, type AddonMeta, type AddonCollectionSetting, type AddonCollectionOverride } from '@/lib/api'
import { SettingsSection } from './shared'
import { useToast } from '@/components/toast-provider'
import { useAddonCollectionStore } from '@/store/addon-collection-store'
import { useConnectionStore } from '@/store/connection-store'

export function WorkspaceCollectionsPanel() {
  const { showToast } = useToast()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const [addonMetas, setAddonMetas] = useState<AddonMeta[]>([])
  const [manifests, setManifests] = useState<Record<string, any>>({})
  const [globalSettings, setGlobalSettings] = useState<AddonCollectionSetting[]>([])
  const [workspaceOverrides, setWorkspaceOverrides] = useState<Map<string, boolean>>(new Map())
  const [loading, setLoading] = useState(true)

  const workspaceId = activeWorkspace?.workspaceId

  useEffect(() => {
    if (workspaceId) loadData()
  }, [workspaceId])

  const loadData = async () => {
    if (!workspaceId) return
    setLoading(true)
    try {
      const [addonsData, globalData, effectiveData] = await Promise.all([
        addonApi.listInstalled(),
        addonCollectionApi.getGlobalSettings(),
        addonCollectionApi.getEffectiveSettings(workspaceId),
      ])
      setAddonMetas(addonsData)
      setGlobalSettings(globalData)

      const manifestMap: Record<string, any> = {}
      await Promise.allSettled(addonsData.map(async (meta) => {
        try {
          manifestMap[meta.id] = await addonApi.getManifest(meta.id)
        } catch {}
      }))
      setManifests(manifestMap)

      const overrides = new Map<string, boolean>()
      for (const item of effectiveData) {
        if (!item.is_global) {
          overrides.set(`${item.addon_id}::${item.collection_id}`, item.enabled)
        }
      }
      setWorkspaceOverrides(overrides)
    } catch (e: any) {
      showToast({ title: 'Failed to load', status: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const getEffectiveEnabled = (s: AddonCollectionSetting): boolean => {
    return workspaceOverrides.get(`${s.addon_id}::${s.collection_id}`) ?? s.enabled
  }

  const getCollectionName = (addonId: string, collectionId: string): string => {
    const manifest = manifests[addonId]
    const col = manifest?.collections?.find((c: any) => c.id === collectionId)
    return col?.name || collectionId
  }

  const toggleOverride = async (addonId: string, collectionId: string, enabled: boolean) => {
    if (!workspaceId) return
    const key = `${addonId}::${collectionId}`
    const globalSetting = globalSettings.find(s => s.addon_id === addonId && s.collection_id === collectionId)

    const newOverrides = new Map(workspaceOverrides)
    if (enabled === globalSetting?.enabled) {
      newOverrides.delete(key)
    } else {
      newOverrides.set(key, enabled)
    }

    try {
      const overridesList: AddonCollectionOverride[] = []
      for (const [k, val] of newOverrides) {
        const [aid, cid] = k.split('::')
        overridesList.push({ addon_id: aid, collection_id: cid, enabled: val })
      }
      await addonCollectionApi.updateWorkspaceOverrides(workspaceId, overridesList)
      setWorkspaceOverrides(newOverrides)
      useAddonCollectionStore.getState().refresh()
    } catch (e: any) {
      showToast({ title: 'Failed to save', status: 'error' })
    }
  }

  if (!workspaceId) {
    return (
      <SettingsSection title="WORKSPACE COLLECTIONS">
        <div className="text-xs text-muted-foreground p-2">Select a workspace first.</div>
      </SettingsSection>
    )
  }

  if (loading) {
    return <SettingsSection title="WORKSPACE COLLECTIONS" loading><div /></SettingsSection>
  }

  return (
    <SettingsSection title="WORKSPACE COLLECTIONS" description="Override collection visibility for this workspace.">
      <div className="space-y-1">
        {globalSettings.map(s => {
          const key = `${s.addon_id}::${s.collection_id}`
          const effectiveEnabled = getEffectiveEnabled(s)
          const isOverridden = workspaceOverrides.has(key)

          return (
            <div key={key} className="flex items-center justify-between py-1.5 px-2 rounded-md hover:bg-accent/50">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs text-muted-foreground shrink-0 w-16 truncate">{manifests[s.addon_id]?.name || s.addon_id}</span>
                <span className="text-sm truncate">{getCollectionName(s.addon_id, s.collection_id)}</span>
                {isOverridden && (
                  <span className="text-[9px] text-orange-500 font-medium shrink-0">(workspace override)</span>
                )}
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={effectiveEnabled}
                  onChange={(e) => toggleOverride(s.addon_id, s.collection_id, e.target.checked)}
                />
                <div className="w-8 h-4 bg-muted rounded-full peer peer-checked:bg-primary after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-background after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
          )
        })}
        {globalSettings.length === 0 && (
          <span className="text-[10px] text-muted-foreground italic py-2 block">No collections available</span>
        )}
      </div>
    </SettingsSection>
  )
}
