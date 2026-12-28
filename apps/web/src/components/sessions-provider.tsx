import { useLayoutEffect, useRef } from 'react'
import { useSessionsTree, type TreeSession, type TreeTab, type TreePane, type TreeTile } from '@/lib/queries'
import { parseTilingDocument, sameColumn } from '@/lib/layout-document'
import { useLayoutStore, type Session, type Column, type Tab, getActiveTab, getActivePanes, getActiveColumns } from '@/store/layout-store'
import { useConnectionStore } from '@/store/connection-store'
import { isMinimized } from '@/types/tiling'

function findNearestPaneId(
  prevState: ReturnType<typeof useLayoutStore.getState>,
  next: Session[],
  wsIdx: number,
  removedId: number,
): number | null {
  const prevWs = prevState.sessions[wsIdx]
  if (!prevWs) return null

  const prevPane = getActivePanes(prevWs).find(p => p.id === removedId)
  const session = next[wsIdx]
  if (!session) return null
  // A minimized pane is out of the layout: focus never lands on one.
  const tabPanes = getActivePanes(session).filter(p => !isMinimized(p))
  const tabColumns = getActiveColumns(session)

  if (prevPane) {
    const colPanes = tabPanes
      .filter(p => p.columnId === prevPane.columnId)
      .sort((a, b) => a.rowIndex - b.rowIndex)
    if (colPanes.length > 0) {
      const idx = Math.min(prevPane.rowIndex, colPanes.length - 1)
      return colPanes[idx]?.id ?? null
    }

    const colIdx = tabColumns.findIndex(c => c.id === prevPane.columnId)
    if (colIdx > 0) {
      const leftCol = tabColumns[colIdx - 1]!
      const leftPanes = tabPanes.filter(p => p.columnId === leftCol.id).sort((a, b) => a.rowIndex - b.rowIndex)
      if (leftPanes.length > 0) return leftPanes[leftPanes.length - 1]!.id
    }
    if (colIdx < tabColumns.length - 1) {
      const rightCol = tabColumns[colIdx + 1]!
      const rightPanes = tabPanes.filter(p => p.columnId === rightCol.id).sort((a, b) => a.rowIndex - b.rowIndex)
      if (rightPanes.length > 0) return rightPanes[0]!.id
    }
  }

  if (tabPanes.length > 0) return tabPanes[0]!.id
  return null
}

/** The pane a session's active tab should focus (its remembered pane). */
function focusedPaneFor(session: Session): number | null {
  const tab = getActiveTab(session)
  const shown = tab?.panes.filter(p => !isMinimized(p)) ?? []
  const remembered = tab?.focusedPaneId
  if (remembered != null && shown.some(p => p.id === remembered)) return remembered
  return shown[0]?.id ?? null
}

function sameStorePane(a: Tab['panes'][number], b: Tab['panes'][number]): boolean {
  return (
    a.id === b.id &&
    a.tabId === b.tabId &&
    a.title === b.title &&
    a.kind === b.kind &&
    a.icon === b.icon &&
    a.cwd === b.cwd &&
    a.columnId === b.columnId &&
    a.rowIndex === b.rowIndex &&
    a.height === b.height &&
    a.status === b.status &&
    JSON.stringify(a.extra ?? null) === JSON.stringify(b.extra ?? null) &&
    JSON.stringify(a.layoutState ?? null) === JSON.stringify(b.layoutState ?? null)
  )
}

function treeToStore(
  tree: ReturnType<typeof useSessionsTree>['tree'],
  prevSessions: Session[],
): Session[] {
  return tree.map((session: TreeSession) => {
    const prevWs = prevSessions.find(w => w.id === session.id)
    const tabs: Tab[]= session.tabs.map((treeTab: TreeTab) => {
      const prevTab = prevWs?.tabs.find(t => t.id === treeTab.id)
      // A layout mutation applies its snapshot immediately; the tree can still
      // hold the previous query result for a beat. Drop that stale rebuild so
      // tab/pin/maximize state is not rolled back.
      if (
        prevTab
        && typeof treeTab.revision === 'number'
        && prevTab.revision != null
        && treeTab.revision < prevTab.revision
      ) {
        return prevTab
      }
      const prevPanes = prevTab?.panes ?? []
      const prevColumns = prevTab?.columns ?? []

      const panes: Tab['panes'] = []
      for (const tile of treeTab.tiles) {
        tile.panes.forEach((p: TreePane, ri: number) => {
          const existing = prevPanes.find(ep => ep.id === p.id)
          // A floating or minimized pane has no column: the snapshot
          // path stores column 0, so the tree path matches it.
          const detached = !!p.layout_state?.float
            || !!p.layout_state?.minimized
          const nextPane = {
            id: p.id,
            tabId: treeTab.id,
            title: p.title,
            kind: p.kind,
            icon: p.icon,
            cwd: p.cwd ?? undefined,
            extra: p.extra,
            columnId: detached ? 0 : tile.id,
            rowIndex: ri,
            height: tile.paneHeights[ri] ?? existing?.height ?? 1,
            status: p.status,
            layoutState: p.layout_state,
          }
          panes.push(existing && sameStorePane(existing, nextPane) ? existing : nextPane)
        })
      }

      // Derive columns from actual panes, not tree tiles. Floating and
      // minimized panes are drawn outside the grid and never own a column.
      const usedColumnIds = [...new Set(
        panes.filter(p => !p.layoutState?.float && !p.layoutState?.minimized).map(p => p.columnId),
      )]
      const layoutType = treeTab.layoutType ?? prevTab?.layoutType ?? 'tiling'
      const document = treeTab.document ?? prevTab?.document
      const tilingDoc = layoutType === 'tiling' || !layoutType.includes(':')
        ? parseTilingDocument(document)
        : null
      const docById = new Map((tilingDoc?.columns ?? []).map(col => [col.id, col]))
      const columns: Column[] = usedColumnIds.map(colId => {
        const existing = prevColumns.find(c => c.id === colId)
        const treeTile = treeTab.tiles.find((t: TreeTile) => t.id === colId)
        const treeIdx = treeTile ? treeTab.tiles.indexOf(treeTile) : -1
        const docCol = docById.get(colId)
        const next: Column = {
          id: colId,
          width: treeIdx >= 0 ? (treeTab.tileWidths[treeIdx] ?? existing?.width ?? 0.5) : (existing?.width ?? 0.5),
          display: docCol?.display ?? existing?.display ?? 'normal',
          pin: docCol ? docCol.pin : (existing?.pin ?? null),
          maximized: docCol?.maximized ?? existing?.maximized ?? false,
          restoreWidth: docCol ? docCol.restore_width : (existing?.restoreWidth ?? null),
          activePaneId: docCol ? docCol.active_pane_id : (existing?.activePaneId ?? null),
        }
        return existing && sameColumn(existing, next) ? existing : next
      })

      const revision = treeTab.revision ?? prevTab?.revision
      const focusedPaneId = prevTab?.focusedPaneId ?? treeTab.focusedPaneId ?? null
      if (
        prevTab
        && prevTab.name === treeTab.name
        && prevTab.layoutType === layoutType
        && prevTab.revision === revision
        && prevTab.focusedPaneId === focusedPaneId
        && prevTab.panes.length === panes.length
        && prevTab.panes.every((pane, i) => pane === panes[i])
        && prevTab.columns.length === columns.length
        && prevTab.columns.every((col, i) => columns[i] != null && sameColumn(col, columns[i]!))
        && JSON.stringify(prevTab.document ?? null) === JSON.stringify(document ?? null)
      ) {
        return prevTab
      }

      return {
        id: treeTab.id,
        name: treeTab.name,
        columns,
        panes,
        layoutType,
        document: prevTab && JSON.stringify(prevTab.document ?? null) === JSON.stringify(document ?? null)
          ? prevTab.document
          : document,
        revision,
        // Prefer the in-session remembered pane; the synced value only seeds
        // tabs we have not seen in this session.
        focusedPaneId,
      }
    })

    const prevFocusedTabStillExists = prevWs?.focusedTabId != null && tabs.some(t => t.id === prevWs.focusedTabId)
    return { id: session.id, name: session.name, customName: session.customName, tabs, focusedTabId: prevFocusedTabStillExists ? prevWs!.focusedTabId : session.focusedTabId ?? tabs[0]?.id ?? null, focusedPaneId: null, activeEnvironmentId: session.activeEnvironmentId, defaultLayoutType: session.defaultLayoutType }
  })
}

export function SessionsProvider({ children }: { children: React.ReactNode }) {
  const { tree, isReady } = useSessionsTree()
  const isInitialMount = useRef(true)
  const prevTreeRef = useRef<typeof tree | null>(null)

  useLayoutEffect(() => {
    if (!isReady) return

    if (isInitialMount.current) {
      isInitialMount.current = false
      prevTreeRef.current = tree
      const store = useLayoutStore.getState()
      const next = treeToStore(tree, store.sessions)

      // A focus restored before the tree existed (web refresh) asks for its
      // session to be focused on first load.
      const pendingFocusIdx = store.pendingFocusSessionId != null
        ? next.findIndex(p => p.id === store.pendingFocusSessionId)
        : -1
      let focusedWs = pendingFocusIdx >= 0 ? pendingFocusIdx : store.focusedWs
      let focusedPaneId: number | null = null

      if (next.length > 0) {
        if (focusedWs >= next.length) focusedWs = 0
        const session = next[focusedWs]
        if (session) focusedPaneId = focusedPaneFor(session)
      }

      useLayoutStore.setState({
        sessions: next,
        focusedWs,
        focusedPaneId,
        pendingFocusSessionId: pendingFocusIdx >= 0 ? null : store.pendingFocusSessionId,
      })
      return
    }

    if (tree === prevTreeRef.current) return
    prevTreeRef.current = tree

    const prevState = useLayoutStore.getState()
    const next = treeToStore(tree, prevState.sessions)
    const currentFocused = prevState.focusedPaneId
    // A create action asks for its new session to be focused; apply that once
    // the tree actually contains the session.
    const pendingFocusIdx = prevState.pendingFocusSessionId != null
      ? next.findIndex(p => p.id === prevState.pendingFocusSessionId)
      : -1
    let focusedWs = pendingFocusIdx >= 0 ? pendingFocusIdx : prevState.focusedWs
    let focusedPaneId: number | null = null

    if (next.length > 0) {
      if (focusedWs >= next.length) focusedWs = 0
      const session = next[focusedWs]
      if (session) {
        const paneExists = getActivePanes(session).some(p => p.id === currentFocused && !isMinimized(p))
        if (pendingFocusIdx >= 0) {
          focusedPaneId = focusedPaneFor(session)
        } else if (paneExists) {
          focusedPaneId = currentFocused
        } else if (currentFocused != null) {
          focusedPaneId = findNearestPaneId(prevState, next, focusedWs, currentFocused)
        } else {
          focusedPaneId = focusedPaneFor(session)
        }
      }
    }

    useLayoutStore.setState({
      sessions: next,
      focusedWs,
      focusedPaneId,
      pendingFocusSessionId: pendingFocusIdx >= 0 ? null : prevState.pendingFocusSessionId,
    })
  }, [tree, isReady])

  return <>{children}</>
}
