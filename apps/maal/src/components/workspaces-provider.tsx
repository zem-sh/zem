import { useLayoutEffect, useRef } from 'react'
import { useWorkspacesTree, type TreeWorkspace } from '@/lib/queries'
import { useTilingStore, type Workspace } from '@/store/tiling-store'

function findNearestPane(
  prevState: ReturnType<typeof useTilingStore.getState>,
  next: Workspace[],
  wsIdx: number,
  removedId: number,
): number | null {
  const prevWs = prevState.workspaces[wsIdx]
  if (!prevWs) return null

  // Find the removed pane's old position in the previous state
  let oldTileIdx = -1
  let oldPaneIdx = -1
  for (let ti = 0; ti < prevWs.tiles.length; ti++) {
    const t = prevWs.tiles[ti]!
    const pi = t.panes.findIndex(p => p.id === removedId)
    if (pi !== -1) {
      oldTileIdx = ti
      oldPaneIdx = pi
      break
    }
  }

  const ws = next[wsIdx]

  // Try the same tile first — pane below (which slid up), then pane above
  if (oldTileIdx !== -1) {
    const tile = ws?.tiles[oldTileIdx]
    if (tile && tile.panes.length > 0) {
      const idx = Math.min(oldPaneIdx, tile.panes.length - 1)
      return tile.panes[idx]?.id ?? null
    }
  }

  // Tile was removed — try adjacent tiles (nearest neighbor)
  if (oldTileIdx !== -1 && ws) {
    // Try left neighbor first
    if (oldTileIdx > 0) {
      const leftTile = ws.tiles[oldTileIdx - 1]
      if (leftTile && leftTile.panes.length > 0) {
        return leftTile.panes[leftTile.panes.length - 1]!.id
      }
    }
    // Try right neighbor
    if (oldTileIdx < ws.tiles.length) {
      const rightTile = ws.tiles[oldTileIdx]
      if (rightTile && rightTile.panes.length > 0) {
        return rightTile.panes[0]!.id
      }
    }
  }

  // Last resort: any pane in the workspace
  if (ws) {
    for (const t of ws.tiles) {
      if (t.panes.length > 0) return t.panes[0]!.id
    }
  }

  return null
}

function treeToStore(tree: TreeWorkspace[]): Workspace[] {
  return tree.map(ws => ({
    id: ws.id,
    name: ws.name,
    customName: ws.customName,
    tiles: ws.tiles.map(t => ({
      id: t.id,
      panes: t.panes.map(p => ({
        id: p.id,
        title: p.title,
        kind: p.kind,
        cwd: p.cwd ?? undefined,
      })),
      focusedPane: t.focusedPane,
      paneHeights: [...t.paneHeights],
    })),
    tileWidths: [...ws.tileWidths],
    focusedTile: ws.focusedTile,
  }))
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
      // On first sync, preserve focus from session restore
      const currentFocused = store.focusedPaneId
      let focusedWs = store.focusedWs
      let focusedPaneId: number | null = null

      if (next.length > 0) {
        if (focusedWs >= next.length) focusedWs = 0
        const ws = next[focusedWs]
        if (ws) {
          const paneExists = ws.tiles.some(t => t.panes.some(p => p.id === currentFocused))
          focusedPaneId = paneExists ? currentFocused : ws.tiles[0]?.panes[0]?.id ?? null
        }
      }

      useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneId })
      return
    }

    // Subsequent syncs: preserve focus if possible
    const prevState = useTilingStore.getState()
    const currentFocused = prevState.focusedPaneId
    let focusedWs = prevState.focusedWs
    let focusedPaneId: number | null = null

    if (next.length > 0) {
      if (focusedWs >= next.length) focusedWs = 0
      const wsIdx = focusedWs
      const ws = next[wsIdx]
      if (ws) {
        const paneExists = ws.tiles.some(t => t.panes.some(p => p.id === currentFocused))
        if (paneExists) {
          focusedPaneId = currentFocused
          // Preserve focusedTile from previous state so new-pane focus survives sync
          const prevWs = prevState.workspaces[wsIdx]
          if (prevWs) {
            ws.focusedTile = Math.min(prevWs.focusedTile, ws.tiles.length - 1)
          }
        } else if (currentFocused != null) {
          // Pane was closed — find nearest neighbor in the same tile or same workspace
          focusedPaneId = findNearestPane(prevState, next, wsIdx, currentFocused)
          // Update focusedTile to match the tile containing the new focused pane
          if (focusedPaneId != null) {
            for (let ti = 0; ti < ws.tiles.length; ti++) {
              if (ws.tiles[ti]!.panes.some(p => p.id === focusedPaneId)) {
                ws.focusedTile = ti
                // Also update the tile's focusedPane index
                const tile = ws.tiles[ti]!
                const pi = tile.panes.findIndex(p => p.id === focusedPaneId!)
                if (pi !== -1) tile.focusedPane = pi
                break
              }
            }
          }
        } else {
          focusedPaneId = ws.tiles[0]?.panes[0]?.id ?? null
        }
      }
    }

    useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneId })
  }, [tree, isReady])

  return <>{children}</>
}
