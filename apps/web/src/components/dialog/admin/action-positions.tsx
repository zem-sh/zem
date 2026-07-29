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
import { actionApi, addonApi, type AddonMeta, type ActionPosition } from '@/lib/api'
import { SettingsSection } from '../settings/shared'
import { useToast } from '@/components/toast-provider'
import { useActionStore } from '@/store/action-store'
import { cn } from '@/lib/utils'

interface ActionPositionsPanelProps {
  addons: AddonMeta[]
}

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

// ─── Item Pill ────────────────────────────────────────────────────────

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

// ─── Draggable Wrapper ────────────────────────────────────────────────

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

// ─── Drop Zone ────────────────────────────────────────────────────────

function DropZone({ id, children, className, label }: {
  id: string
  children: React.ReactNode
  className?: string
  label?: string
}) {
  const { setNodeRef, isOver } = useDroppable({ id })

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "transition-all rounded-lg",
        className,
        isOver && "ring-2 ring-primary/40 bg-primary/5"
      )}
    >
      {label && isOver && (
        <div className="text-[9px] text-primary text-center py-1">{label}</div>
      )}
      {children}
    </div>
  )
}

// ─── Drop Slot (for items within zones) ───────────────────────────────

function DropSlot({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })

  return (
    <div ref={setNodeRef} className={cn("transition-all", isOver && "opacity-50")}>
      {children}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────

export function ActionPositionsPanel({ addons }: ActionPositionsPanelProps) {
  const { showToast } = useToast()
  const [positions, setPositions] = useState<ActionPosition[]>([])
  const [loading, setLoading] = useState(true)
  const [activeDrag, setActiveDrag] = useState<{ item: ActionPosition; zone: string } | null>(null)
  const [manifests, setManifests] = useState<Record<string, any>>({})

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } })
  )

  useEffect(() => {
    loadSettings()
  }, [])

  const loadSettings = async () => {
    try {
      const [data, manifestMap] = await Promise.all([
        actionApi.getPositions(),
        loadManifests(),
      ])
      setPositions(data)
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

  const save = async (newPositions: ActionPosition[]) => {
    try {
      const active = newPositions.filter(s => s.location !== 'disabled')
      await actionApi.updatePositions(active)
      setPositions(newPositions)
      useActionStore.getState().refresh()
    } catch (e: any) {
      showToast({ title: 'Failed to save', status: 'error' })
    }
  }

  const poolItems = positions.filter(s => s.location === 'disabled').sort((a, b) => a.sort_order - b.sort_order)
  const barLeftItems = positions.filter(s => s.location === 'statusbar-left').sort((a, b) => a.sort_order - b.sort_order)
  const barRightItems = positions.filter(s => s.location === 'statusbar-right').sort((a, b) => a.sort_order - b.sort_order)
  const tabItems = positions.filter(s => s.location === 'tabbar').sort((a, b) => a.sort_order - b.sort_order)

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

    if (!over) {
      const loc = draggedItem.location
      if (loc.startsWith('statusbar') || loc === 'tabbar') {
        const newPositions = positions.map(s => {
          if (itemKey(s) === itemKey(draggedItem)) {
            return { ...s, location: 'disabled' as const, sort_order: 0 }
          }
          return s
        })
        save(newPositions)
      }
      return
    }

    const overId = over.id as string

    // Determine target zone
    let targetZone: 'disabled' | 'statusbar-left' | 'statusbar-right' | 'tabbar' = 'disabled'
    let targetIndex = -1

    if (overId === 'drop:pool') {
      targetZone = 'disabled'
    } else if (overId === 'drop:bar-left') {
      targetZone = 'statusbar-left'
      targetIndex = barLeftItems.length
    } else if (overId === 'drop:bar-right') {
      targetZone = 'statusbar-right'
      targetIndex = barRightItems.length
    } else if (overId === 'drop:tab') {
      targetZone = 'tabbar'
      targetIndex = tabItems.length
    } else if (overId.startsWith('slot:bar-left:')) {
      targetZone = 'statusbar-left'
      targetIndex = parseInt(overId.split(':')[2], 10)
    } else if (overId.startsWith('slot:bar-right:')) {
      targetZone = 'statusbar-right'
      targetIndex = parseInt(overId.split(':')[2], 10)
    } else if (overId.startsWith('slot:tab:')) {
      targetZone = 'tabbar'
      targetIndex = parseInt(overId.split(':')[2], 10)
    }

    const sourceZone = draggedItem.location

    // Same zone reorder
    if (sourceZone === targetZone && targetZone !== 'disabled' && targetIndex >= 0) {
      const zoneItems = sourceZone === 'statusbar-left' ? barLeftItems
        : sourceZone === 'statusbar-right' ? barRightItems
          : tabItems
      const fromIndex = zoneItems.findIndex(s => itemKey(s) === itemKey(draggedItem))

      if (fromIndex >= 0 && fromIndex !== targetIndex) {
        const reordered = arrayMove(zoneItems, fromIndex, targetIndex)
        const newPositions = positions.map(s => {
          if (s.location !== targetZone) return s
          const idx = reordered.findIndex(r => itemKey(r) === itemKey(s))
          return idx >= 0 ? { ...s, sort_order: idx } : s
        })
        save(newPositions)
        return
      }
    }

    const targetZoneItems = targetZone === 'statusbar-left' ? barLeftItems
      : targetZone === 'statusbar-right' ? barRightItems
        : targetZone === 'tabbar' ? tabItems
          : []
    const sort_order = targetIndex >= 0 ? targetIndex : targetZoneItems.length

    const newPositions = positions.map(s => {
      if (itemKey(s) === itemKey(draggedItem)) {
        return { ...s, location: targetZone, sort_order }
      }
      return s
    })
    save(newPositions)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={rectIntersection}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="space-y-4">
        {/* Pool Items */}
        <SettingsSection
          title="ITEMS"
          description="Drag items to the status bar or tab bar below."
          className="p-1"
        >
          <DropZone id="drop:pool">
            {poolItems.length === 0 ? (
              <span className="text-[10px] text-muted-foreground italic py-1">No items available</span>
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

        {/* Status Bar */}
        <SettingsSection
          title="STATUS BAR"
          description="Items shown in the bottom status bar. Drop on left or right side."
          className="p-1"
        >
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

        {/* Tab Bar */}
        <SettingsSection
          title="TAB BAR"
          description="Items shown on the right side of the tab bar."
          className="p-1"
        >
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
