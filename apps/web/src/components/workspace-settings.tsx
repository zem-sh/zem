import { useState, useEffect } from 'react'
import { actionApi, type EffectiveActionPosition, type ActionWorkspaceOverride } from '@/lib/api'
import { Button } from './ui/button'
import { useToast } from '@/components/toast-provider'
import { cn } from '@/lib/utils'

interface WorkspaceSettingsProps {
  workspaceId: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function WorkspaceSettings({ workspaceId, open, onOpenChange }: WorkspaceSettingsProps) {
  const { showToast } = useToast()
  const [items, setItems] = useState<EffectiveActionPosition[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (open) {
      loadSettings()
    }
  }, [open, workspaceId])

  const loadSettings = async () => {
    try {
      const data = await actionApi.getEffectivePositionsFlat(workspaceId)
      setItems(data)
    } catch (e: any) {
      showToast({
        title: 'Failed to load settings',
        description: e?.message || 'Could not load workspace settings',
        status: 'error',
      })
    } finally {
      setLoading(false)
    }
  }

  const moveToLocation = (item: EffectiveActionPosition, newLocation: 'statusbar-left' | 'statusbar-right' | 'tabbar') => {
    const newItems = items.map(i =>
      i.addon_id === item.addon_id && i.item_type === item.item_type && i.item_id === item.item_id
        ? { ...i, location: newLocation }
        : i
    )
    setItems(newItems)
    saveOverrides(newItems)
  }

  const removeFromLocation = (item: EffectiveActionPosition) => {
    const newItems = items.map(i =>
      i.addon_id === item.addon_id && i.item_type === item.item_type && i.item_id === item.item_id
        ? { ...i, location: 'disabled' as const }
        : i
    )
    setItems(newItems)
    saveOverrides(newItems)
  }

  const saveOverrides = async (newItems: EffectiveActionPosition[]) => {
    const overrides: ActionWorkspaceOverride[] = newItems
      .filter(i => !i.is_global)
      .map(i => ({
        addon_id: i.addon_id,
        item_type: i.item_type,
        item_id: i.item_id,
        location: i.location,
        sort_order: i.sort_order,
      }))

    try {
      await actionApi.updateWorkspaceOverrides(workspaceId, overrides)
    } catch (e: any) {
      showToast({
        title: 'Failed to save',
        description: e?.message || 'Could not save settings',
        status: 'error',
      })
    }
  }

  const resetToGlobal = async () => {
    try {
      await actionApi.updateWorkspaceOverrides(workspaceId, [])
      await loadSettings()
      showToast({ title: 'Reset to global settings', status: 'success' })
    } catch (e: any) {
      showToast({
        title: 'Failed to reset',
        description: e?.message || 'Could not reset settings',
        status: 'error',
      })
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={() => onOpenChange(false)} />
      <div className="relative bg-background border border-border rounded-xl shadow-lg w-[500px] max-h-[80vh] overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div>
            <h2 className="text-sm font-semibold">Workspace UI Settings</h2>
            <p className="text-xs text-muted-foreground">Override global settings for this workspace</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={resetToGlobal}>
              Reset
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </div>

        <div className="p-4 overflow-auto max-h-[calc(80vh-64px)]">
          {loading ? (
            <div className="text-xs text-muted-foreground text-center py-8">Loading...</div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <h3 className="text-[11px] font-medium text-muted-foreground uppercase">Status Bar Items</h3>
                <div className="space-y-1">
                  {items.filter(i => i.location !== 'tabbar').map((item) => (
                    <div
                      key={`${item.addon_id}:${item.item_id}`}
                      className={cn(
                        "flex items-center gap-2 p-2 rounded-lg transition-colors",
                        !item.is_global && "bg-accent/30"
                      )}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-foreground truncate">{item.item_id}</div>
                        {!item.is_global && (
                          <div className="text-[10px] text-muted-foreground italic">Customized</div>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => moveToLocation(item, 'statusbar-left')}
                          className={item.location === 'statusbar-left' ? "text-green-500" : ""}
                        >
                          ←
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => moveToLocation(item, 'statusbar-right')}
                          className={item.location === 'statusbar-right' ? "text-green-500" : ""}
                        >
                          →
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => removeFromLocation(item)}
                          className={item.location === 'disabled' ? "text-muted-foreground" : "text-red-500"}
                        >
                          ×
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-[11px] font-medium text-muted-foreground uppercase">Tab Bar Items</h3>
                <div className="space-y-1">
                  {items.filter(i => i.location === 'tabbar').map((item) => (
                    <div
                      key={`${item.addon_id}:${item.item_id}`}
                      className={cn(
                        "flex items-center gap-2 p-2 rounded-lg transition-colors",
                        !item.is_global && "bg-accent/30"
                      )}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-foreground truncate">{item.item_id}</div>
                        {!item.is_global && (
                          <div className="text-[10px] text-muted-foreground italic">Customized</div>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => moveToLocation(item, 'tabbar')}
                          className={item.location === 'tabbar' ? "text-green-500" : ""}
                        >
                          →
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => removeFromLocation(item)}
                          className={item.location === 'disabled' ? "text-muted-foreground" : "text-red-500"}
                        >
                          ×
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
