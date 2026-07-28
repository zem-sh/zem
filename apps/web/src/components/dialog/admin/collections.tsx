import { useState, useEffect } from 'react'
import { addonCollectionApi, addonApi, type AddonMeta, type AddonCollectionSetting } from '@/lib/api'
import { SettingsSection } from '../settings/shared'
import { useToast } from '@/components/toast-provider'
import { useAddonCollectionStore } from '@/store/addon-collection-store'

interface CollectionsPanelProps {
  addons: AddonMeta[]
}

export function CollectionsPanel({ addons }: CollectionsPanelProps) {
  const { showToast } = useToast()
  const [settings, setSettings] = useState<AddonCollectionSetting[]>([])
  const [loading, setLoading] = useState(true)
  const [manifests, setManifests] = useState<Record<string, any>>({})

  useEffect(() => {
    loadSettings()
  }, [])

  const loadSettings = async () => {
    try {
      const [data, manifestMap] = await Promise.all([
        addonCollectionApi.getGlobalSettings(),
        loadManifests(),
      ])
      setSettings(data)
      setManifests(manifestMap)
    } catch (e: any) {
      showToast({ title: 'Failed to load', status: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const loadManifests = async () => {
    const result: Record<string, any> = {}
    await Promise.allSettled(addons.map(async (meta) => {
      try {
        result[meta.id] = await addonApi.getManifest(meta.id)
      } catch {}
    }))
    return result
  }

  const toggleCollection = async (addonId: string, collectionId: string, enabled: boolean) => {
    const newSettings = settings.map(s => {
      if (s.addon_id === addonId && s.collection_id === collectionId) {
        return { ...s, enabled }
      }
      return s
    })
    try {
      await addonCollectionApi.updateGlobalSettings(newSettings)
      setSettings(newSettings)
      useAddonCollectionStore.getState().refresh()
    } catch (e: any) {
      showToast({ title: 'Failed to save', status: 'error' })
    }
  }

  const getCollectionName = (addonId: string, collectionId: string): string => {
    const manifest = manifests[addonId]
    const col = manifest?.collections?.find((c: any) => c.id === collectionId)
    return col?.name || collectionId
  }

  if (loading) {
    return <SettingsSection title="COLLECTIONS" loading><div /></SettingsSection>
  }

  return (
    <SettingsSection title="COLLECTIONS" description="Enable or disable collections across all add-ons.">
      <div className="space-y-1">
        {settings.map(s => (
          <div key={`${s.addon_id}::${s.collection_id}`} className="flex items-center justify-between py-1.5 px-2 rounded-md hover:bg-accent/50">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-muted-foreground shrink-0 w-16 truncate">{manifests[s.addon_id]?.name || s.addon_id}</span>
              <span className="text-sm truncate">{getCollectionName(s.addon_id, s.collection_id)}</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={s.enabled}
                onChange={(e) => toggleCollection(s.addon_id, s.collection_id, e.target.checked)}
              />
              <div className="w-8 h-4 bg-muted rounded-full peer peer-checked:bg-primary after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-background after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-full" />
            </label>
          </div>
        ))}
        {settings.length === 0 && (
          <span className="text-[10px] text-muted-foreground italic py-2 block">No collections available</span>
        )}
      </div>
    </SettingsSection>
  )
}
