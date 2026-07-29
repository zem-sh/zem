import { useState, useEffect } from 'react'
import * as ReactDOM from 'react-dom'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  rectIntersection,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { Globe, ChevronDown, ChevronUp, Plus, GripVertical, GitBranch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { actionApi, addonApi, type AddonMeta, type ActionPosition, type ActionWorkspaceOverride } from '@/lib/api'
import { SettingsSection } from './shared'
import { useToast } from '@/components/toast-provider'
import { useActionStore } from '@/store/action-store'
import { useConnectionStore } from '@/store/connection-store'
import { cn } from '@/lib/utils'

function itemKey(item: ActionPosition): string {
  return `${item.addon_id}::${item.item_id}`
}

function getItemDisplayInfo(item: ActionPosition, manifests: Record<string, any>) {
  const manifest = manifests[item.addon_id]
  const addonName = manifests[item.addon_id]?.name ?? item.addon_id

  const action = manifest?.actions?.find((a: any) => a.id === item.item_id)
  if (action) {
    return { iconChar: action.icon || item.item_id.charAt(0).toUpperCase(), label: action.title || action.id, addonName, itemType: 'action' as const, color: 'text-purple-500' }
  }

  const cmd = manifest?.commands?.find((c: any) => c.name === item.item_id)
  const iconChar = cmd?.icon || item.item_id.charAt(0).toUpperCase()
  return { iconChar, label: cmd?.title || item.item_id, addonName, itemType: 'action' as const, color: 'text-purple-500' }
}

function ItemPill({ item, manifests, isDragging, compact }: {
  item: ActionPosition
  manifests: Record<string, any>
  isDragging?: boolean
  compact?: boolean
}) {
  const info = getItemDisplayInfo(item, manifests)
  return (
    <div className={cn(
      "flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] select-none transition-all",
      "bg-card border border-border hover:border-border/80 border-l-2 border-l-purple-500",
      isDragging && "opacity-40 shadow-sm"
    )}>
      <span className={cn("size-3 shrink-0 flex items-center justify-center text-[9px] font-bold", info.color)}>
        {info.iconChar}
      </span>
      <span className="text-foreground truncate max-w-[100px]">{info.label}</span>
      {!compact && (
        <span className={cn("text-[9px] font-medium px-1 py-0.5 rounded text-purple-400 bg-purple-500/10")}>
          {info.itemType}
        </span>
      )}
    </div>
  )
}

function DragItem({ item, manifests, zone, compact }: {
  item: ActionPosition
  manifests: Record<string, any>
  zone: string
  compact?: boolean
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `drag:${zone}:${itemKey(item)}`,
    data: { item, zone },
  })
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className="cursor-grab active:cursor-grabbing">
      <ItemPill item={item} manifests={manifests} isDragging={isDragging} compact={compact} />
    </div>
  )
}

function DropZone({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div ref={setNodeRef} className={cn("transition-all rounded-lg", className, isOver && "ring-2 ring-primary/40 bg-primary/5")}>
      {children}
    </div>
  )
}

function DropSlot({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div ref={setNodeRef} className={cn("transition-all", isOver && "opacity-50")}>
      {children}
    </div>
  )
}

export function WorkspaceActionPositionsPanel() {
  const { showToast } = useToast()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const [addonMetas, setAddonMetas] = useState<AddonMeta[]>([])
  const [manifests, setManifests] = useState<Record<string, any>>({})
  const [globalPositions, setGlobalPositions] = useState<ActionPosition[]>([])
  const [workspaceOverrides, setWorkspaceOverrides] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [activeDrag, setActiveDrag] = useState<{ item: ActionPosition; zone: string } | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 3 } }))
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
        actionApi.getPositions(),
        actionApi.getEffectivePositions(workspaceId),
      ])
      setAddonMetas(addonsData)
      setGlobalPositions(globalData)

      // Fetch manifests for display info
      const manifestMap: Record<string, any> = {}
      await Promise.allSettled(addonsData.map(async (meta) => {
        try {
          manifestMap[meta.id] = await addonApi.getManifest(meta.id)
        } catch { }
      }))
      setManifests(manifestMap)

      // Build override map from effective data
      const overrides = new Map<string, string>()
      for (const item of effectiveData) {
        if (!item.is_global) {
          overrides.set(`${item.addon_id}::${item.item_id}`, item.location)
        }
      }
      setWorkspaceOverrides(overrides)
    } catch (e: any) {
      showToast({ title: 'Failed to load', status: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const getEffectiveLocation = (item: ActionPosition): string => {
    return workspaceOverrides.get(itemKey(item)) ?? item.location
  }

  const saveOverrides = async (newOverrides: Map<string, string>) => {
    if (!workspaceId) return
    try {
      const overridesList: ActionWorkspaceOverride[] = []
      let order = 0
      for (const [key, location] of newOverrides) {
        const [addonId, itemId] = key.split('::')
        const item = globalPositions.find(s => itemKey(s) === key)
        if (item && location !== item.location) {
          overridesList.push({
            addon_id: addonId,
            item_type: item.item_type as 'action',
            item_id: itemId,
            location: location as 'statusbar-left' | 'statusbar-right' | 'tabbar',
            sort_order: order++,
          })
        }
      }
      await actionApi.updateWorkspaceOverrides(workspaceId, overridesList)
      setWorkspaceOverrides(newOverrides)
      useActionStore.getState().refresh()
    } catch (e: any) {
      showToast({ title: 'Failed to save', status: 'error' })
    }
  }

  const poolItems = globalPositions.filter(s => getEffectiveLocation(s) === 'disabled').sort((a, b) => a.sort_order - b.sort_order)
  const barLeftItems = globalPositions.filter(s => getEffectiveLocation(s) === 'statusbar-left').sort((a, b) => a.sort_order - b.sort_order)
  const barRightItems = globalPositions.filter(s => getEffectiveLocation(s) === 'statusbar-right').sort((a, b) => a.sort_order - b.sort_order)
  const tabItems = globalPositions.filter(s => getEffectiveLocation(s) === 'tabbar').sort((a, b) => a.sort_order - b.sort_order)

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { item: ActionPosition; zone: string } | undefined
    if (data) setActiveDrag(data)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveDrag(null)
    const activeData = active.data.current as { item: ActionPosition; zone: string } | undefined
    if (!activeData) return

    const draggedItem = activeData.item
    const draggedKey = itemKey(draggedItem)

    if (!over) {
      // Dropped on nothing - reset to global
      const newOverrides = new Map(workspaceOverrides)
      newOverrides.delete(draggedKey)
      saveOverrides(newOverrides)
      return
    }

    const overId = over.id as string
    let targetLocation: string = 'disabled'

    if (overId === 'drop:pool') targetLocation = 'disabled'
    else if (overId === 'drop:bar-left') targetLocation = 'statusbar-left'
    else if (overId === 'drop:bar-right') targetLocation = 'statusbar-right'
    else if (overId === 'drop:tab') targetLocation = 'tabbar'
    else if (overId.startsWith('slot:bar-left:')) targetLocation = 'statusbar-left'
    else if (overId.startsWith('slot:bar-right:')) targetLocation = 'statusbar-right'
    else if (overId.startsWith('slot:tab:')) targetLocation = 'tabbar'

    const newOverrides = new Map(workspaceOverrides)
    if (targetLocation === draggedItem.location) {
      newOverrides.delete(draggedKey)
    } else {
      newOverrides.set(draggedKey, targetLocation)
    }
    saveOverrides(newOverrides)
  }

  if (!workspaceId) {
    return (
      <SettingsSection title="WORKSPACE UI ITEMS">
        <div className="text-xs text-muted-foreground p-2">Select a workspace first.</div>
      </SettingsSection>
    )
  }

  if (loading) {
    return <SettingsSection title="WORKSPACE UI ITEMS" loading><div /></SettingsSection>
  }

  return (
    <DndContext sensors={sensors} collisionDetection={rectIntersection} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="space-y-4">
        <SettingsSection title="ITEMS" description="Drag items to the status bar or tab bar below.">
          <DropZone id="drop:pool">
            {poolItems.length === 0 ? (
              <span className="text-[10px] text-muted-foreground italic py-1">All items are in use</span>
            ) : (
              (() => {
                const grouped = new Map<string, ActionPosition[]>()
                const addonOrder: string[] = []
                for (const item of poolItems) {
                  if (!grouped.has(item.addon_id)) {
                    grouped.set(item.addon_id, [])
                    addonOrder.push(item.addon_id)
                  }
                  grouped.get(item.addon_id)!.push(item)
                }
                return addonOrder.map(addonId => {
                  const items = grouped.get(addonId)!
                  const addonName = manifests[addonId]?.name ?? addonId
                  return (
                    <div key={addonId} className="mb-2 last:mb-0">
                      <span className="text-xs px-2 uppercase text-muted-foreground/60 shrink-0 w-10 ">{addonName}</span>
                      <div className="flex flex-wrap gap-1.5 bg-background p-2 rounded-lg">
                        {items.map(item => (
                          <DragItem key={itemKey(item)} item={item} manifests={manifests} zone="pool" />
                        ))}
                      </div>
                    </div>
                  )
                })
              })()
            )}
          </DropZone>
        </SettingsSection>

        <SettingsSection title="STATUS BAR" description="Items shown in the bottom status bar.">
          <span className="text-xs px-2  uppercase text-muted-foreground/60 shrink-0 w-10">Left</span>
          <DropZone id="drop:bar-left" className="flex bg-background mt-2  items-center gap-3 h-10 text-xs text-muted-foreground p-2 rounded-md ring-1 ring-border/50">
            <span className="shrink-0">NORMAL</span>
            <div className="flex items-center gap-1 shrink-0">
              <Globe className="size-3" />
              <span className="text-foreground">dev</span>
              <ChevronDown className="size-2.5" />
            </div>
            {barLeftItems.map((item, index) => (
              <DropSlot key={itemKey(item)} id={`slot:bar-left:${index}`}>
                <DragItem item={item} manifests={manifests} zone="bar-left" compact />
              </DropSlot>
            ))}
            {barLeftItems.length === 0 && <span className="text-[10px] flex-1 text-center text-muted-foreground italic">Drop here</span>}
          </DropZone>
          <span className="text-xs px-2 uppercase text-muted-foreground/60 shrink-0 w-10 ">Right</span>
          <DropZone id="drop:bar-right" className="flex bg-background mt-2  h-10  items-center gap-2 text-xs text-muted-foreground p-2 rounded-md ring-1 ring-border/50 justify-end">
            {barRightItems.map((item, index) => (
              <DropSlot key={itemKey(item)} id={`slot:bar-right:${index}`}>
                <DragItem item={item} manifests={manifests} zone="bar-right" compact />
              </DropSlot>
            ))}
            {barRightItems.length === 0 && <span className="text-[10px] text-muted-foreground italic">Drop here</span>}
            <ChevronDown className="size-3 text-muted-foreground/60 shrink-0" />
          </DropZone>
        </SettingsSection>

        <SettingsSection title="TAB BAR" description="Items shown on the right side of the tab bar.">
          <DropZone id="drop:tab" className="bg-background border border-border  p-1 h-10">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <div className="flex-1 flex items-center gap-2">
                <div className="px-4 py-0.5 border border-border bg-pane rounded-sm text-foreground">Tab 1</div>
                <div className="px-4 py-0.5 border border-border bg-pane rounded-sm opacity-75">Tab 2</div>
                <Button variant="ghost" size="icon-sm"><Plus className="size-3" /></Button>
              </div>
              {tabItems.map((item, index) => (
                <DropSlot key={itemKey(item)} id={`slot:tab:${index}`}>
                  <DragItem item={item} manifests={manifests} zone="tab" compact />
                </DropSlot>
              ))}
              <Button variant="ghost" size="icon-xs"><ChevronUp className="size-3" /></Button>
            </div>
          </DropZone>
        </SettingsSection>
      </div>

      {ReactDOM.createPortal(
        <DragOverlay dropAnimation={null}>
          {activeDrag && (
            <div className="cursor-grabbing opacity-90">
              <ItemPill item={activeDrag.item} manifests={manifests} compact={activeDrag.zone !== 'pool'} />
            </div>
          )}
        </DragOverlay>,
        document.body
      )}
    </DndContext>
  )
}
