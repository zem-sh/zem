import { useLayoutEffect, useRef } from 'react'
import { useWorkspacesTree, type TreeWorkspace } from '@/lib/queries'
import { useTilingStore, type Workspace } from '@/store/tiling-store'

function treeToStore(tree: TreeWorkspace[]): Workspace[] {
  return tree.map(ws => ({
    uuid: ws.uuid,
    name: ws.name,
    customName: ws.customName,
    tiles: ws.tiles.map(t => ({
      uuid: t.uuid,
      panes: t.panes.map(p => ({
        uuid: p.uuid,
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
      const currentFocused = store.focusedPaneUuid
      let focusedWs = store.focusedWs
      let focusedPaneUuid: string | null = null

      if (next.length > 0) {
        if (focusedWs >= next.length) focusedWs = 0
        const ws = next[focusedWs]
        if (ws) {
          const paneExists = ws.tiles.some(t => t.panes.some(p => p.uuid === currentFocused))
          focusedPaneUuid = paneExists ? currentFocused : ws.tiles[0]?.panes[0]?.uuid ?? null
        }
      }

      useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneUuid })
      return
    }

    // Subsequent syncs: preserve focus if possible
    const currentFocused = useTilingStore.getState().focusedPaneUuid
    let focusedWs = useTilingStore.getState().focusedWs
    let focusedPaneUuid: string | null = null

    if (next.length > 0) {
      if (focusedWs >= next.length) focusedWs = 0
      const ws = next[focusedWs]
      if (ws) {
        const paneExists = ws.tiles.some(t => t.panes.some(p => p.uuid === currentFocused))
        focusedPaneUuid = paneExists ? currentFocused : ws.tiles[0]?.panes[0]?.uuid ?? null
      }
    }

    useTilingStore.setState({ workspaces: next, focusedWs, focusedPaneUuid })
  }, [tree, isReady])

  return <>{children}</>
}
