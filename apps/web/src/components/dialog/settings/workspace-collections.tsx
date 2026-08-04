import { useState, useEffect } from 'react'
import { Lock } from 'lucide-react'
import { collectionApi, type Collection, type CollectionOverride } from '@/lib/api'
import { SettingsSection } from './shared'
import { useToast } from '@/components/toast-provider'
import { useCollectionStore } from '@/store/collection-store'
import { useConnectionStore } from '@/store/connection-store'

export function WorkspaceCollectionsPanel() {
  const { showToast } = useToast()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const canEdit = useConnectionStore(s => s.canEdit)
  const [collections, setCollections] = useState<Collection[]>([])
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map())
  const [loading, setLoading] = useState(true)

  const workspaceId = activeWorkspace?.workspaceId

  useEffect(() => {
    if (workspaceId) loadData()
  }, [workspaceId])

  const loadData = async () => {
    if (!workspaceId) return
    setLoading(true)
    try {
      const items = await collectionApi.list(workspaceId)
      setCollections(items)

      const overridesMap = new Map<string, boolean>()
      for (const item of items) {
        if (!item.is_global) {
          overridesMap.set(item.id, item.enabled)
        }
      }
      setOverrides(overridesMap)
    } catch {
      showToast({ title: 'Failed to load', status: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const getEffectiveEnabled = (c: Collection): boolean => {
    return overrides.get(c.id) ?? c.enabled
  }

  const toggleOverride = async (c: Collection, enabled: boolean) => {
    if (!workspaceId || !canEdit) return

    const newOverrides = new Map(overrides)
    if (enabled === c.enabled) {
      newOverrides.delete(c.id)
    } else {
      newOverrides.set(c.id, enabled)
    }

    try {
      const overridesList: CollectionOverride[] = []
      for (const [cid, val] of newOverrides) {
        overridesList.push({ collection_id: cid, enabled: val })
      }
      await collectionApi.updateWorkspaceOverrides(workspaceId, overridesList)
      setOverrides(newOverrides)
      useCollectionStore.getState().refresh()
    } catch {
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
        {collections.map(c => {
          const effectiveEnabled = getEffectiveEnabled(c)
          const isOverridden = overrides.has(c.id)

          return (
            <div key={c.id} className="flex items-center justify-between py-1.5 px-2 rounded-md hover:bg-accent/50">
              <div className="flex items-center gap-2 min-w-0">
                {c.managed_by === 'addon' && <Lock className="size-3 text-muted-foreground/40 shrink-0" />}
                <span className="text-sm truncate">{c.name}</span>
                {c.rule_count > 0 && (
                  <span className="text-[10px] text-muted-foreground/60 shrink-0">{c.rule_count} rule{c.rule_count === 1 ? '' : 's'}</span>
                )}
                {isOverridden && (
                  <span className="text-[9px] text-orange-500 font-medium shrink-0">(workspace override)</span>
                )}
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={effectiveEnabled}
                  disabled={!canEdit}
                  onChange={(e) => toggleOverride(c, e.target.checked)}
                />
                <div className="w-8 h-4 bg-muted rounded-full peer peer-checked:bg-primary after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-background after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-full peer-disabled:opacity-50 peer-disabled:cursor-not-allowed" />
              </label>
            </div>
          )
        })}
        {collections.length === 0 && (
          <span className="text-[10px] text-muted-foreground italic py-2 block">No collections available</span>
        )}
      </div>
    </SettingsSection>
  )
}
