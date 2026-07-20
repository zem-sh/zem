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
import { Globe, ChevronDown, ChevronUp, Plus, GripVertical, Clock, Calendar, Zap, GitBranch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { addonUiApi, type AddonInfo, type AddonUiSetting } from '@/lib/api'
import { SettingsSection } from '../settings/shared'
import { useToast } from '@/components/toast-provider'
import { useAddonUiStore } from '@/store/addon-ui-store'
import { cn } from '@/lib/utils'

interface UiItemsPanelProps {
  addons: AddonInfo[]
}

// ─── Helpers ──────────────────────────────────────────────────────────

function itemKey(item: AddonUiSetting): string {
  return `${item.addon_id}::${item.item_id}`
}

function getItemDisplayInfo(item: AddonUiSetting, addons: AddonInfo[]) {
  const addon = addons.find(a => a.id === item.addon_id)
  const addonName = addon?.name ?? item.addon_id

  if (item.item_type === 'status') {
    const iconMap: Record<string, typeof Clock> = {
      server_time: Clock,
      server_date: Calendar,
    }
    const Icon = iconMap[item.item_id] || Zap
    return { icon: Icon, label: item.item_id, addonName, color: 'text-blue-500' }
  }

  // Command
  const cmd = addon?.commands?.find((c: any) => c.name === item.item_id)
  const iconChar = cmd?.icon || item.item_id.charAt(0).toUpperCase()
  return { iconChar, label: cmd?.title || item.item_id, addonName, color: 'text-purple-500' }
}

// ─── Item Pill ────────────────────────────────────────────────────────

function ItemPill({ item, addons, isDragging }: {
  item: AddonUiSetting
  addons: AddonInfo[]
  isDragging?: boolean
}) {
  const info = getItemDisplayInfo(item, addons)

  return (
    <div className={cn(
      "flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] select-none transition-all",
      "bg-card border border-border hover:border-border/80",
      isDragging && "opacity-40 shadow-sm"
    )}>
      {'icon' in info ? (
        <info.icon className={cn("size-3 shrink-0", info.color)} />
      ) : (
        <span className={cn("size-3 shrink-0 flex items-center justify-center text-[9px] font-bold", info.color)}>
          {info.iconChar}
        </span>
      )}
      <span className="text-foreground truncate max-w-[100px]">{info.label}</span>
      <span className="text-muted-foreground text-[9px] truncate max-w-[60px]">{info.addonName}</span>
    </div>
  )
}

// ─── Draggable Wrapper ────────────────────────────────────────────────

function DragItem({ item, addons, zone }: {
  item: AddonUiSetting
  addons: AddonInfo[]
  zone: string
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `drag:${zone}:${itemKey(item)}`,
    data: { item, zone },
  })

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className="cursor-grab active:cursor-grabbing"
    >
      <ItemPill item={item} addons={addons} isDragging={isDragging} />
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
        isOver && "ring-2 ring-primary/40 bg-primary/5",
        className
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

export function UiItemsPanel({ addons }: UiItemsPanelProps) {
  const { showToast } = useToast()
  const [settings, setSettings] = useState<AddonUiSetting[]>([])
  const [loading, setLoading] = useState(true)
  const [activeDrag, setActiveDrag] = useState<{ item: AddonUiSetting; zone: string } | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } })
  )

  useEffect(() => {
    loadSettings()
  }, [])

  const loadSettings = async () => {
    try {
      const data = await addonUiApi.getGlobalSettings()
      setSettings(data)
    } catch (e: any) {
      showToast({ title: 'Failed to load', status: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const save = async (newSettings: AddonUiSetting[]) => {
    try {
      await addonUiApi.updateGlobalSettings(newSettings)
      setSettings(newSettings)
      useAddonUiStore.getState().refresh()
    } catch (e: any) {
      showToast({ title: 'Failed to save', status: 'error' })
    }
  }

  // Split items
  const poolItems = settings.filter(s => s.location === 'disabled').sort((a, b) => a.sort_order - b.sort_order)
  const barLeftItems = settings.filter(s => s.location === 'statusbar-left').sort((a, b) => a.sort_order - b.sort_order)
  const barRightItems = settings.filter(s => s.location === 'statusbar-right').sort((a, b) => a.sort_order - b.sort_order)
  const tabItems = settings.filter(s => s.location === 'tabbar').sort((a, b) => a.sort_order - b.sort_order)

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { item: AddonUiSetting; zone: string } | undefined
    if (data) setActiveDrag(data)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveDrag(null)

    const activeData = active.data.current as { item: AddonUiSetting; zone: string } | undefined
    if (!activeData) return

    const draggedItem = activeData.item

    // Dropped on nothing - remove from zone if it was in one
    if (!over) {
      const loc = draggedItem.location
      if (loc.startsWith('statusbar') || loc === 'tabbar') {
        const newSettings = settings.map(s => {
          if (itemKey(s) === itemKey(draggedItem)) {
            return { ...s, location: 'disabled' as const, sort_order: 0 }
          }
          return s
        })
        save(newSettings)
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
        const newSettings = settings.map(s => {
          if (s.location !== targetZone) return s
          const idx = reordered.findIndex(r => itemKey(r) === itemKey(s))
          return idx >= 0 ? { ...s, sort_order: idx } : s
        })
        save(newSettings)
        return
      }
    }

    // Move to different zone
    const targetZoneItems = targetZone === 'statusbar-left' ? barLeftItems
      : targetZone === 'statusbar-right' ? barRightItems
        : targetZone === 'tabbar' ? tabItems
          : []
    const sort_order = targetIndex >= 0 ? targetIndex : targetZoneItems.length

    const newSettings = settings.map(s => {
      if (itemKey(s) === itemKey(draggedItem)) {
        return { ...s, location: targetZone, sort_order }
      }
      return s
    })
    save(newSettings)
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
        >
          <DropZone id="drop:pool" className="bg-background border border-border p-2 min-h-[60px]">
            <div className="flex flex-wrap gap-1.5">
              {poolItems.map(item => (
                <DragItem key={itemKey(item)} item={item} addons={addons} zone="pool" />
              ))}
              {poolItems.length === 0 && (
                <span className="text-[10px] text-muted-foreground italic py-1">No items available</span>
              )}
            </div>
          </DropZone>
        </SettingsSection>

        {/* Status Bar */}
        <SettingsSection
          title="STATUS BAR"
          description="Items shown in the bottom status bar. Drop on left or right side."
        >
          <div className="bg-background border border-border p-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {/* Left side drop zone */}
              <DropZone id="drop:bar-left" className="flex items-center gap-3 flex-1 min-w-0 p-1 rounded">
                <span className="w-20 shrink-0">NORMAL</span>
                <span className="text-border w-16 shrink-0 text-center">-------</span>
                <div className="flex items-center gap-1 w-36 shrink-0">
                  <Globe className="size-3" />
                  <span className="text-foreground">dev</span>
                  <ChevronDown className="size-2.5" />
                </div>
                <span className="text-border w-4 shrink-0 text-center">|</span>
                <span className="w-8 shrink-0 text-center">[—]</span>

                {barLeftItems.map((item, index) => (
                  <DropSlot key={itemKey(item)} id={`slot:bar-left:${index}`}>
                    <DragItem item={item} addons={addons} zone="bar-left" />
                  </DropSlot>
                ))}

                {barLeftItems.length === 0 && (
                  <span className="text-[10px] text-muted-foreground italic">Drop here</span>
                )}
              </DropZone>

              {/* Right side drop zone */}
              <DropZone id="drop:bar-right" className="flex items-center gap-1 shrink-0 p-1 rounded">
                {barRightItems.map((item, index) => (
                  <DropSlot key={itemKey(item)} id={`slot:bar-right:${index}`}>
                    <DragItem item={item} addons={addons} zone="bar-right" />
                  </DropSlot>
                ))}

                {barRightItems.length === 0 && (
                  <span className="text-[10px] text-muted-foreground italic">Drop here</span>
                )}

                <div className="flex items-center gap-1 w-20 shrink-0">
                  <GitBranch className="size-3" />
                  <span className="truncate">main</span>
                </div>
                <span className="text-green-500 w-8 shrink-0 text-right">+24</span>
                <span className="text-red-500 w-8 shrink-0 text-right">-12</span>
              </DropZone>
            </div>
          </div>
        </SettingsSection>

        {/* Tab Bar */}
        <SettingsSection
          title="TAB BAR"
          description="Items shown on the right side of the tab bar."
        >
          <DropZone id="drop:tab" className="bg-background border border-border p-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <div className="flex-1 flex items-center gap-2">
                <div className="px-2.5 py-1 border border-border rounded-md text-foreground">Tab 1</div>
                <div className="px-2.5 py-1 border border-border rounded-md opacity-75">Tab 2</div>
                <Button variant="ghost" size="icon-sm"><Plus className="size-3" /></Button>
              </div>

              {tabItems.map((item, index) => (
                <DropSlot key={itemKey(item)} id={`slot:tab:${index}`}>
                  <DragItem item={item} addons={addons} zone="tab" />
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
              <ItemPill item={activeDrag.item} addons={addons} />
            </div>
          )}
        </DragOverlay>,
        document.body
      )}
    </DndContext>
  )
}
