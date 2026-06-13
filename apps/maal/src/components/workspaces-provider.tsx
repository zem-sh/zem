import { useLayoutEffect, useRef } from 'react'
import { useWorkspacesTree } from '@/lib/queries'
import { useTilingStore, type Workspace } from '@/store/tiling-store'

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

function treeToStore(tree: ReturnType<typeof useWorkspacesTree>['tree']): Workspace[] {
  return tree.map(ws => {
    const columns = ws.tiles.map((t) => ({
      id: t.id,
      width: ws.tileWidths[ws.tiles.indexOf(t)] ?? 0.5,
    }))

    const panes: Workspace['panes'] = []
    for (const tile of ws.tiles) {
      tile.panes.forEach((p, ri) => {
        panes.push({
          id: p.id,
          title: p.title,
          kind: p.kind,
          cwd: p.cwd ?? undefined,
          columnId: tile.id,
          rowIndex: ri,
          height: tile.paneHeights[ri] ?? 1,
        })
      })
    }

    return { id: ws.id, name: ws.name, customName: ws.customName, columns, panes }
  })
}

export function WorkspacesProvider({ children }: { children: React.ReactNode }) {
  const { tree, isReady } = useWorkspacesTree()
  const isInitialMount = useRef(true)

  useLayoutEffect(() => {
    if (!isReady) return

    const store = useTilingStore.getState()
    const next = treeToStore(tree)

    if (isInitialMount.current) {
      isInitialMount.current = false
      const currentFocused = store.focusedPaneId
      let focusedWs = store.focusedWs
      let focusedPaneId: number | null = null

      if (next.length > 0) {
        if (focusedWs >= next.length) focusedWs = 0
        const ws = next[focusedWs]
        if (ws) {
          const paneExists = ws.panes.some(p => p.id === currentFocused)
          focusedPaneId = paneExists ? currentFocused : ws.panes[0]?.id ?? null
        }
      }

      useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneId })
      return
    }

    const prevState = useTilingStore.getState()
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
