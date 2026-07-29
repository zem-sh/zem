import { useState, useEffect } from 'react'
import * as ReactDOM from 'react-dom'
import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors,
  useDroppable, useDraggable, rectIntersection,
  type DragStartEvent, type DragEndEvent,
} from '@dnd-kit/core'
import { Globe, ChevronDown, ChevronUp, Plus, Package } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { actionApi, type EffectiveActionPosition, type EffectiveActionPositionGroup } from '@/lib/api'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { SettingsSection } from './shared'
import { useToast } from '@/components/toast-provider'
import { useActionStore } from '@/store/action-store'
import { useConnectionStore } from '@/store/connection-store'
import { cn } from '@/lib/utils'

function Pill({ item, isDragging }: { item: EffectiveActionPosition; isDragging?: boolean }) {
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
  item: EffectiveActionPosition; zone: string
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

export function WorkspaceActionPanel() {
  const { showToast } = useToast()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const [groups, setGroups] = useState<EffectiveActionPositionGroup[]>([])
  const [overrides, setOverrides] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [activeDrag, setActiveDrag] = useState<{ item: EffectiveActionPosition; zone: string } | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 3 } }))
  const workspaceId = activeWorkspace?.workspaceId

  useEffect(() => { if (workspaceId) load() }, [workspaceId])

  const items = groups.flatMap(g => g.actions)
  const addonMap = new Map(groups.map(g => [g.addon.id, g.addon]))

  const load = async () => {
    if (!workspaceId) return
    setLoading(true)
    try {
      const [globalGroups, effGroups] = await Promise.all([
        actionApi.getPositions(),
        actionApi.getEffectivePositions(workspaceId),
      ])
      setGroups(effGroups)
      const ov = new Map<string, string>()
      for (const group of effGroups) {
        for (const item of group.actions) {
          if (!item.is_global) ov.set(`${item.addon_id}::${item.item_id}`, item.location)
        }
      }
      setOverrides(ov)
    } catch { showToast({ title: 'Failed to load', status: 'error' })
    } finally { setLoading(false) }
  }

  const loc = (item: EffectiveActionPosition) => overrides.get(`${item.addon_id}::${item.item_id}`) ?? item.location

  const save = async (next: Map<string, string>) => {
    if (!workspaceId) return
    try {
      const list: Array<{ addon_id: string; item_type: 'action'; item_id: string; location: 'statusbar-left' | 'statusbar-right' | 'tabbar' | 'disabled'; sort_order: number }> = []
      let order = 0
      for (const [k, location] of next) {
        const [addonId, itemId] = k.split('::')
        const item = items.find(s => s.addon_id === addonId && s.item_id === itemId)
        if (item && location !== item.location) {
          list.push({ addon_id: addonId, item_type: 'action', item_id: itemId, location: location as any, sort_order: order++ })
        }
      }
      await actionApi.updateWorkspaceOverrides(workspaceId, list)
      setOverrides(next)
      useActionStore.getState().refresh()
    } catch { showToast({ title: 'Failed to save', status: 'error' }) }
  }

  const pool = items.filter(s => loc(s) === 'disabled').sort((a, b) => a.sort_order - b.sort_order)
  const left = items.filter(s => loc(s) === 'statusbar-left').sort((a, b) => a.sort_order - b.sort_order)
  const right = items.filter(s => loc(s) === 'statusbar-right').sort((a, b) => a.sort_order - b.sort_order)
  const tab = items.filter(s => loc(s) === 'tabbar').sort((a, b) => a.sort_order - b.sort_order)

  const onDragStart = (e: DragStartEvent) => {
    const d = e.active.data.current as { item: EffectiveActionPosition; zone: string } | undefined
    if (d) setActiveDrag(d)
  }

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    setActiveDrag(null)
    const ad = active.data.current as { item: EffectiveActionPosition; zone: string } | undefined
    if (!ad) return
    const dragged = ad.item
    const draggedKey = `${dragged.addon_id}::${dragged.item_id}`

    if (!over) {
      const next = new Map(overrides)
      next.delete(draggedKey)
      save(next)
      return
    }

    const oid = over.id as string
    let target = 'disabled'
    if (oid === 'drop:pool') target = 'disabled'
    else if (oid === 'drop:left') target = 'statusbar-left'
    else if (oid === 'drop:right') target = 'statusbar-right'
    else if (oid === 'drop:tab') target = 'tabbar'
    else if (oid.startsWith('slot:l:')) target = 'statusbar-left'
    else if (oid.startsWith('slot:r:')) target = 'statusbar-right'
    else if (oid.startsWith('slot:t:')) target = 'tabbar'

    const next = new Map(overrides)
    if (target === dragged.location) { next.delete(draggedKey) } else { next.set(draggedKey, target) }
    save(next)
  }

  if (!workspaceId) return (
    <SettingsSection title="WORKSPACE ACTIONS">
      <div className="text-xs text-muted-foreground p-2">Select a workspace first.</div>
    </SettingsSection>
  )

  if (loading) return <SettingsSection title="WORKSPACE ACTIONS" loading><div /></SettingsSection>

  return (
    <DndContext sensors={sensors} collisionDetection={rectIntersection} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="space-y-4">
        <SettingsSection title="ITEMS">
          <DropZone id="drop:pool">
            {pool.length === 0 ? (
              <span className="text-[10px] text-muted-foreground italic py-1">All items are in use</span>
            ) : groups.filter(g => g.actions.some(a => loc(a) === 'disabled')).map(group => {
              const groupPool = group.actions.filter(a => loc(a) === 'disabled')
              if (groupPool.length === 0) return null
              const meta = addonMap.get(group.addon.id)
              return (
                <div key={group.addon.id} className="mb-3 last:mb-0">
                  <div className="flex items-center gap-1.5 px-1 py-1">
                    <Package className="size-3 text-muted-foreground/60" />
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
        </SettingsSection>

        <SettingsSection title="STATUS BAR">
          <span className="text-xs px-2 uppercase text-muted-foreground/60">Left</span>
          <DropZone id="drop:left" className="flex bg-background mt-2 items-center gap-3 h-10 text-xs text-muted-foreground p-2 rounded-md ring-1 ring-border/50">
            <span className="shrink-0">NORMAL</span>
            <div className="flex items-center gap-1 shrink-0">
              <Globe className="size-3" /><span className="text-foreground">dev</span><ChevronDown className="size-2.5" />
            </div>
            {left.map((item, i) => <Slot key={`${item.addon_id}::${item.item_id}`} id={`slot:l:${i}`}><DragItem item={item} zone="left" /></Slot>)}
            {left.length === 0 && <span className="text-[10px] flex-1 text-center text-muted-foreground italic">Drop here</span>}
          </DropZone>
          <span className="text-xs px-2 uppercase text-muted-foreground/60">Right</span>
          <DropZone id="drop:right" className="flex bg-background mt-2 h-10 items-center gap-2 text-xs text-muted-foreground p-2 rounded-md ring-1 ring-border/50 justify-end">
            {right.map((item, i) => <Slot key={`${item.addon_id}::${item.item_id}`} id={`slot:r:${i}`}><DragItem item={item} zone="right" /></Slot>)}
            {right.length === 0 && <span className="text-[10px] text-muted-foreground italic">Drop here</span>}
            <ChevronDown className="size-3 text-muted-foreground/60 shrink-0" />
          </DropZone>
        </SettingsSection>

        <SettingsSection title="TAB BAR">
          <DropZone id="drop:tab" className="bg-background border border-border p-1 h-10">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <div className="flex-1 flex items-center gap-2">
                <div className="px-4 py-0.5 border border-border bg-pane rounded-sm text-foreground">Tab 1</div>
                <div className="px-4 py-0.5 border border-border bg-pane rounded-sm opacity-75">Tab 2</div>
                <Button variant="ghost" size="icon-sm"><Plus className="size-3" /></Button>
              </div>
              {tab.map((item, i) => <Slot key={`${item.addon_id}::${item.item_id}`} id={`slot:t:${i}`}><DragItem item={item} zone="tab" /></Slot>)}
              <Button variant="ghost" size="icon-xs"><ChevronUp className="size-3" /></Button>
            </div>
          </DropZone>
        </SettingsSection>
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
