import { useLayoutEffect, useRef } from 'react'
import { useWorkspacesTree } from '@/lib/queries'
import { useTilingStore, type Workspace, type Column } from '@/store/tiling-store'

function findNearestPaneId(
  prevState: ReturnType<typeof useTilingStore.getState>,
  next: Workspace[],
  wsIdx: number,
  removedId: number,
): number | null {
  const prevWs = prevState.workspaces[wsIdx]
  if (!prevWs) return null

  const prevPane = prevWs.panes.find(p => p.id === removedId)
  const ws = next[wsIdx]
  if (!ws) return null

  if (prevPane) {
    const colPanes = ws.panes
      .filter(p => p.columnId === prevPane.columnId)
      .sort((a, b) => a.rowIndex - b.rowIndex)
    if (colPanes.length > 0) {
      const idx = Math.min(prevPane.rowIndex, colPanes.length - 1)
      return colPanes[idx]?.id ?? null
    }

    const colIdx = ws.columns.findIndex(c => c.id === prevPane.columnId)
    if (colIdx > 0) {
      const leftCol = ws.columns[colIdx - 1]!
      const leftPanes = ws.panes.filter(p => p.columnId === leftCol.id).sort((a, b) => a.rowIndex - b.rowIndex)
      if (leftPanes.length > 0) return leftPanes[leftPanes.length - 1]!.id
    }
    if (colIdx < ws.columns.length - 1) {
      const rightCol = ws.columns[colIdx + 1]!
      const rightPanes = ws.panes.filter(p => p.columnId === rightCol.id).sort((a, b) => a.rowIndex - b.rowIndex)
      if (rightPanes.length > 0) return rightPanes[0]!.id
    }
  }

  if (ws.panes.length > 0) return ws.panes[0]!.id
  return null
}

function treeToStore(
  tree: ReturnType<typeof useWorkspacesTree>['tree'],
  prevWorkspaces: Workspace[],
): Workspace[] {
  return tree.map(ws => {
    const prevWs = prevWorkspaces.find(w => w.id === ws.id)
    const prevPanes = prevWs?.panes ?? []
    const prevColumns = prevWs?.columns ?? []

    const panes: Workspace['panes'] = []
    for (const tile of ws.tiles) {
      tile.panes.forEach((p, ri) => {
        const existing = prevPanes.find(ep => ep.id === p.id)
        panes.push({
          id: p.id,
          title: p.title,
          kind: p.kind,
          cwd: p.cwd ?? undefined,
          columnId: existing?.columnId ?? tile.id,
          rowIndex: existing?.rowIndex ?? ri,
          height: existing?.height ?? (tile.paneHeights[ri] ?? 1),
        })
      })
    }

    // Derive columns from actual panes, not tree tiles
    const usedColumnIds = [...new Set(panes.map(p => p.columnId))]
    const columns: Column[] = usedColumnIds.map(colId => {
      const existing = prevColumns.find(c => c.id === colId)
      const treeTile = ws.tiles.find(t => t.id === colId)
      const treeIdx = treeTile ? ws.tiles.indexOf(treeTile) : -1
      return {
        id: colId,
        width: existing?.width ?? (treeIdx >= 0 ? (ws.tileWidths[treeIdx] ?? 0.5) : 0.5),
      }
    })

    return { id: ws.id, name: ws.name, customName: ws.customName, columns, panes, focusedPaneId: ws.focusedPaneId }
  })
}

export function WorkspacesProvider({ children }: { children: React.ReactNode }) {
  const { tree, isReady } = useWorkspacesTree()
  const isInitialMount = useRef(true)
  const prevTreeRef = useRef(tree)

  useLayoutEffect(() => {
    if (!isReady) return

    if (isInitialMount.current) {
      isInitialMount.current = false
      const store = useTilingStore.getState()
      const next = treeToStore(tree, store.workspaces)
      const currentFocused = store.focusedPaneId
      let focusedWs = store.focusedWs
      let focusedPaneId: number | null = null

      if (next.length > 0) {
        if (focusedWs >= next.length) focusedWs = 0
        const ws = next[focusedWs]
        if (ws) {
          const serverFocused = ws.focusedPaneId ?? null
          const paneExists = serverFocused != null
            ? ws.panes.some(p => p.id === serverFocused)
            : false
          focusedPaneId = paneExists ? serverFocused : currentFocused != null && ws.panes.some(p => p.id === currentFocused)
            ? currentFocused
            : ws.panes[0]?.id ?? null
        }
      }

      useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneId })
      prevTreeRef.current = tree
      return
    }

    if (tree === prevTreeRef.current) return
    prevTreeRef.current = tree

    const prevState = useTilingStore.getState()
    const next = treeToStore(tree, prevState.workspaces)
    const currentFocused = prevState.focusedPaneId
    let focusedWs = prevState.focusedWs
    let focusedPaneId: number | null = null

    if (next.length > 0) {
      if (focusedWs >= next.length) focusedWs = 0
      const ws = next[focusedWs]
      if (ws) {
        const paneExists = ws.panes.some(p => p.id === currentFocused)
        if (paneExists) {
          focusedPaneId = currentFocused
        } else if (currentFocused != null) {
          focusedPaneId = findNearestPaneId(prevState, next, focusedWs, currentFocused)
        } else {
          focusedPaneId = ws.panes[0]?.id ?? null
        }
      }
    }

    useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneId })
  }, [tree, isReady])

  return <>{children}</>
}
