import { Collection } from './sidebar-collection'
import type { TreeWorkspace } from '@/lib/queries'

export function SidebarCollections({
  collectionGroups,
  groupsWithItems,
  collectionPanes,
  workspaces,
  stableRatios,
  isGroupCollapsed,
  onCollectionOpenChange,
  onFirstDragStart,
}: {
  collectionGroups: Array<{ id: string; name: string }>
  groupsWithItems: Set<string>
  collectionPanes: Map<string, Array<{ id: number; title: string; kind: string; icon: string | null; cwd: string | null; status: string; collection: string | null }>>
  workspaces: TreeWorkspace[]
  stableRatios: number[]
  isGroupCollapsed: (i: number) => boolean
  onCollectionOpenChange: (groupIdx: number, open: boolean) => void
  onFirstDragStart: (e: React.MouseEvent) => void
}) {
  const totalGroups = 1 + collectionGroups.length

  const groupFlex = (i: number, base: number): string => {
    if (isGroupCollapsed(i)) return "0 0 auto"
    const expanded = Array.from({ length: totalGroups }, (_, j) => j).filter(j => !isGroupCollapsed(j))
    if (expanded.length <= 1) return "1"
    const sum = expanded.reduce((s, j) => s + stableRatios[j], 0)
    return String(base / sum)
  }

  return (
    <>
      {collectionGroups.map((col, idx) => {
        const groupIdx = idx + 1
        return (
          <div key={col.id}>
            <div
              className="h-1 mx-1 rounded-full cursor-row-resize hover:bg-sidebar-accent hover:opacity-80 transition-colors shrink-0"
              style={{ display: !isGroupCollapsed(groupIdx) ? undefined : "none" }}
              onMouseDown={idx === 0 ? onFirstDragStart : undefined}
            />
            <Collection
              collection={col}
              panes={collectionPanes.get(col.id) ?? []}
              workspaces={workspaces}
              isEmpty={!groupsWithItems.has(col.id)}
              onOpenChange={(open) => onCollectionOpenChange(groupIdx, open)}
              style={{ flex: groupFlex(groupIdx, stableRatios[groupIdx]) }}
            />
          </div>
        )
      })}
    </>
  )
}
