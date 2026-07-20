import { useState, useRef } from 'react'
import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar"
import { Accordion } from "./accordion"
import { useLayoutStore } from "@/store/layout-store"
import { ScrollFade } from "./scroll-fade"
import { PaneItem } from './sidebar-project'
import type { TreeProject } from '@/lib/queries'

export function Collection({
  collection,
  panes,
  projects,
  isEmpty,
  onOpenChange,
  style,
  className,
}: {
  collection: { id: string; name: string }
  panes: Array<{ id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collection: string | null }>
  projects: TreeProject[]
  isEmpty: boolean
  onOpenChange?: (open: boolean) => void
  style?: React.CSSProperties
  className?: string
}) {
  const { focusedPaneId, focusPaneById } = useLayoutStore()
  const [isOpen, setIsOpen] = useState(!isEmpty)
  const prevEmpty = useRef(isEmpty)

  if (prevEmpty.current !== isEmpty) {
    prevEmpty.current = isEmpty
    const nextOpen = !isEmpty
    setIsOpen(nextOpen)
    onOpenChange?.(nextOpen)
  }

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    onOpenChange?.(open)
  }

  return (
    <SidebarGroup className={`min-h-0 overflow-hidden t-resize ${className ?? ''}`} style={style}>
      <Accordion
        open={isOpen}
        onOpenChange={handleOpenChange}
        title={<SidebarGroupLabel>{collection.name}</SidebarGroupLabel>}
      >
        <div className="flex flex-col text-sm min-h-0">
          <ScrollFade>
            {panes.map((pane) => {
              const project = projects.find(w =>
                w.tabs.some(t =>
                  t.tiles.some(tile =>
                    tile.panes.some(p => p.id === pane.id)
                  )
                )
              )
              return (
                <PaneItem
                  key={pane.id}
                  pane={pane}
                  isFocused={focusedPaneId === pane.id}
                  isHovered={false}
                  onHover={() => {}}
                  showProjectName
                  projectName={project?.name}
                  onFocusPane={() => focusPaneById(pane.id)}
                />
              )
            })}
          </ScrollFade>
          {isEmpty && (
            <p className="text-muted-foreground text-xs px-2 py-3 text-center">No items in this collection</p>
          )}
        </div>
      </Accordion>
    </SidebarGroup>
  )
}
