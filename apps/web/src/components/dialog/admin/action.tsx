import { useState, useEffect } from 'react'
import { Icon } from '@zem-sh/pane'
import * as ReactDOM from 'react-dom'
import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors,
  useDroppable, useDraggable, rectIntersection,
  type DragStartEvent, type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { HugeiconsIcon } from '@hugeicons/react'
import { ChevronDownIcon, ChevronUpIcon, GlobeIcon, PackageIcon, PlusIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { actionApi, type ActionPosition, type ActionPositionGroup } from '@/lib/api'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { DialogSection } from '../shared'
import { useToast } from '@/components/toast-provider'
import { useActionStore } from '@/store/action-store'
import { cn } from '@/lib/utils'

function Pill({ item, isDragging }: { item: ActionPosition; isDragging?: boolean }) {
  return (
    <div className={cn(
      "flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] select-none transition-all group relative",
      "bg-card border border-border hover:border-border/80",
      isDragging && "opacity-40 shadow-sm"
    )} title={item.description || item.title || item.item_id}>
      <span className="size-3 shrink-0 flex items-center justify-center text-foreground">
        {renderIconOrEmoji(item.icon, <span className="text-[9px] font-bold">{item.item_id.charAt(0).toUpperCase()}</span>, 'size-3')}
      </span>
      <span className="text-foreground truncate max-w-[100px]">{item.title || item.item_id}</span>
    </div>
  )
}

function DragItem({ item, zone }: {
  item: ActionPosition; zone: string
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `drag:${zone}:${item.addon_id}::${item.item_id}`,
    data: { item, zone },
  })
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className="cursor-grab active:cursor-grabbing">
      <Pill item={item} isDragging={isDragging} />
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

function Slot({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <div ref={setNodeRef} className={cn("transition-all", isOver && "opacity-50")}>{children}</div>
}

export function ActionPanel() {
  const { showToast } = useToast()
  const [groups, setGroups] = useState<ActionPositionGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [activeDrag, setActiveDrag] = useState<{ item: ActionPosition; zone: string } | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 3 } }))

  useEffect(() => { load() }, [])

  const positions = groups.flatMap(g => g.actions)
  const addonMap = new Map(groups.map(g => [g.addon.id, g.addon]))

  const load = async () => {
    try {
      setGroups(await actionApi.getPositions())
    } catch { showToast({ title: 'Failed to load', status: 'error' })
    } finally { setLoading(false) }
  }

  const save = async (next: ActionPosition[]) => {
    try {
      // Send the full list including disabled items so disabling an action
      // persists as a `disabled` row instead of being resurrected at its
      // declared default location on the next sync.
      await actionApi.updatePositions(next)
      // Re-group after save
      const updatedGroups = await actionApi.getPositions()
      setGroups(updatedGroups)
      useActionStore.getState().refresh()
    } catch { showToast({ title: 'Failed to save', status: 'error' }) }
  }

  const pool = positions.filter(s => s.location === 'disabled').sort((a, b) => a.sort_order - b.sort_order)
  const left = positions.filter(s => s.location === 'statusbar-left').sort((a, b) => a.sort_order - b.sort_order)
  const right = positions.filter(s => s.location === 'statusbar-right').sort((a, b) => a.sort_order - b.sort_order)
  const tab = positions.filter(s => s.location === 'tabbar').sort((a, b) => a.sort_order - b.sort_order)

  const onDragStart = (e: DragStartEvent) => {
    const d = e.active.data.current as { item: ActionPosition; zone: string } | undefined
    if (d) setActiveDrag(d)
  }

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    setActiveDrag(null)
    const ad = active.data.current as { item: ActionPosition; zone: string } | undefined
    if (!ad) return
    const dragged = ad.item
    const key = `${dragged.addon_id}::${dragged.item_id}`

    if (!over) {
      if (dragged.location.startsWith('statusbar') || dragged.location === 'tabbar') {
        save(positions.map(s => `${s.addon_id}::${s.item_id}` === key ? { ...s, location: 'disabled' as const, sort_order: 0 } : s))
      }
      return
    }

    const oid = over.id as string
    let zone: 'disabled' | 'statusbar-left' | 'statusbar-right' | 'tabbar' = 'disabled'
    let idx = -1

    if (oid === 'drop:pool') zone = 'disabled'
    else if (oid === 'drop:left') { zone = 'statusbar-left'; idx = left.length }
    else if (oid === 'drop:right') { zone = 'statusbar-right'; idx = right.length }
    else if (oid === 'drop:tab') { zone = 'tabbar'; idx = tab.length }
    else if (oid.startsWith('slot:l:')) { zone = 'statusbar-left'; idx = parseInt(oid.split(':')[2], 10) }
    else if (oid.startsWith('slot:r:')) { zone = 'statusbar-right'; idx = parseInt(oid.split(':')[2], 10) }
    else if (oid.startsWith('slot:t:')) { zone = 'tabbar'; idx = parseInt(oid.split(':')[2], 10) }

    const src = dragged.location
    const zoneItems = src === 'statusbar-left' ? left : src === 'statusbar-right' ? right : tab

    if (src === zone && zone !== 'disabled' && idx >= 0) {
      const from = zoneItems.findIndex(s => `${s.addon_id}::${s.item_id}` === key)
      if (from >= 0 && from !== idx) {
        const reordered = arrayMove(zoneItems, from, idx)
        save(positions.map(s => s.location !== zone ? s : { ...s, sort_order: reordered.findIndex(r => `${r.addon_id}::${r.item_id}` === `${s.addon_id}::${s.item_id}`) }))
        return
      }
    }

    const tgt = zone === 'statusbar-left' ? left : zone === 'statusbar-right' ? right : tab
    save(positions.map(s => `${s.addon_id}::${s.item_id}` === key ? { ...s, location: zone, sort_order: idx >= 0 ? idx : tgt.length } : s))
  }

  if (loading) return null

  return (
    <DndContext sensors={sensors} collisionDetection={rectIntersection} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="space-y-4">
        <DialogSection title="ACTIONS" className="p-1">
          <DropZone id="drop:pool">
            {pool.length === 0 ? (
              <span className="text-[10px] text-muted-foreground italic py-1">No items available</span>
            ) : groups.filter(g => g.actions.some(a => a.location === 'disabled')).map(group => {
              const groupPool = group.actions.filter(a => a.location === 'disabled')
              if (groupPool.length === 0) return null
              const meta = addonMap.get(group.addon.id)
              return (
                <div key={group.addon.id} className="mb-3 last:mb-0">
                  <div className="flex items-center gap-1.5 px-1 py-1">
                    <Icon icon={PackageIcon} size="sm" className="text-muted-foreground/60" />
                    <span className="text-xs font-medium text-muted-foreground/80">{meta?.name || group.addon.id}</span>
                    {meta?.description && <span className="text-[10px] text-muted-foreground/40 ml-1">— {meta.description}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 bg-background p-2 rounded-lg">
                    {groupPool.map(item => <DragItem key={`${item.addon_id}::${item.item_id}`} item={item} zone="pool" />)}
                  </div>
                </div>
              )
            })}
          </DropZone>
        </DialogSection>

        <DialogSection title="STATUS BAR" className="p-1">
          <span className="text-xs px-2 uppercase text-muted-foreground/60">Left</span>
          <DropZone id="drop:left" className="flex bg-background mt-2 items-center gap-3 h-10 text-xs text-muted-foreground p-2 rounded-md ring-1 ring-border/50">
            <span className="shrink-0">NORMAL</span>
            <div className="flex items-center gap-1 shrink-0">
              <Icon icon={GlobeIcon} size="sm" /><span className="text-foreground">dev</span><Icon
                                                                                                                 icon={ChevronDownIcon}
                                                                                                                 size="xs"
                                                                                                               />
            </div>
            {left.map((item, i) => <Slot key={`${item.addon_id}::${item.item_id}`} id={`slot:l:${i}`}><DragItem item={item} zone="left" /></Slot>)}
            {left.length === 0 && <span className="text-[10px] flex-1 text-center text-muted-foreground italic">Drop here</span>}
          </DropZone>
          <span className="text-xs px-2 uppercase text-muted-foreground/60">Right</span>
          <DropZone id="drop:right" className="flex bg-background mt-2 h-10 items-center gap-2 text-xs text-muted-foreground p-2 rounded-md ring-1 ring-border/50 justify-end">
            {right.map((item, i) => <Slot key={`${item.addon_id}::${item.item_id}`} id={`slot:r:${i}`}><DragItem item={item} zone="right" /></Slot>)}
            {right.length === 0 && <span className="text-[10px] text-muted-foreground italic">Drop here</span>}
            <Icon icon={ChevronDownIcon} size="sm" className="text-muted-foreground/60 shrink-0" />
          </DropZone>
        </DialogSection>

        <DialogSection title="TAB BAR" className="p-1">
          <DropZone id="drop:tab" className="bg-background border border-border p-1 h-10">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <div className="flex-1 flex items-center gap-2">
                <div className="px-4 py-0.5 border border-border bg-pane rounded-sm text-foreground">Tab 1</div>
                <div className="px-4 py-0.5 border border-border bg-pane rounded-sm opacity-75">Tab 2</div>
                <Button variant="ghost" size="icon-sm"><HugeiconsIcon icon={PlusIcon} className="size-3" /></Button>
              </div>
              {tab.map((item, i) => <Slot key={`${item.addon_id}::${item.item_id}`} id={`slot:t:${i}`}><DragItem item={item} zone="tab" /></Slot>)}
              <Button variant="ghost" size="icon-xs"><HugeiconsIcon icon={ChevronUpIcon} className="size-3" /></Button>
            </div>
          </DropZone>
        </DialogSection>
      </div>

      {ReactDOM.createPortal(
        <DragOverlay dropAnimation={null}>
          {activeDrag && <div className="cursor-grabbing opacity-90"><Pill item={activeDrag.item} /></div>}
        </DragOverlay>,
        document.body
      )}
    </DndContext>
  )
}
