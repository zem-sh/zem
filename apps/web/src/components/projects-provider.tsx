import { useLayoutEffect, useRef } from 'react'
import { useProjectsTree, type TreeProject, type TreeTab, type TreePane, type TreeTile } from '@/lib/queries'
import { useLayoutStore, type Project, type Column, type Tab, getActiveTab, getActivePanes, getActiveColumns } from '@/store/layout-store'
import { useConnectionStore } from '@/store/connection-store'

function findNearestPaneId(
  prevState: ReturnType<typeof useLayoutStore.getState>,
  next: Project[],
  wsIdx: number,
  removedId: number,
): number | null {
  const prevWs = prevState.projects[wsIdx]
  if (!prevWs) return null

  const prevPane = getActivePanes(prevWs).find(p => p.id === removedId)
  const project = next[wsIdx]
  if (!project) return null
  const tabPanes = getActivePanes(project)
  const tabColumns = getActiveColumns(project)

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

/** The pane a project's active tab should focus (its remembered pane). */
function focusedPaneFor(project: Project): number | null {
  const tab = getActiveTab(project)
  const remembered = tab?.focusedPaneId
  if (remembered != null && tab?.panes.some(p => p.id === remembered)) return remembered
  return tab?.panes[0]?.id ?? null
}

function treeToStore(
  tree: ReturnType<typeof useProjectsTree>['tree'],
  prevProjects: Project[],
): Project[] {
  return tree.map((project: TreeProject) => {
    const prevWs = prevProjects.find(w => w.id === project.id)
    const tabs: Tab[]= project.tabs.map((treeTab: TreeTab) => {
      const prevTab = prevWs?.tabs.find(t => t.id === treeTab.id)
      const prevPanes = prevTab?.panes ?? []
      const prevColumns = prevTab?.columns ?? []

      const panes: Tab['panes'] = []
      for (const tile of treeTab.tiles) {
        tile.panes.forEach((p: TreePane, ri: number) => {
          const existing = prevPanes.find(ep => ep.id === p.id)
          panes.push({
            id: p.id,
            tabId: treeTab.id,
            title: p.title,
            kind: p.kind,
            icon: p.icon,
            cwd: p.cwd ?? undefined,
            extra: p.extra,
            columnId: tile.id,
            rowIndex: ri,
            height: tile.paneHeights[ri] ?? existing?.height ?? 1,
          })
        })
      }

      // Derive columns from actual panes, not tree tiles
      const usedColumnIds = [...new Set(panes.map(p => p.columnId))]
      const columns: Column[] = usedColumnIds.map(colId => {
        const existing = prevColumns.find(c => c.id === colId)
        const treeTile = treeTab.tiles.find((t: TreeTile) => t.id === colId)
        const treeIdx = treeTile ? treeTab.tiles.indexOf(treeTile) : -1
        return {
          id: colId,
          width: treeIdx >= 0 ? (treeTab.tileWidths[treeIdx] ?? existing?.width ?? 0.5) : (existing?.width ?? 0.5),
        }
      })

      return {
        id: treeTab.id,
        name: treeTab.name,
        columns,
        panes,
        // Prefer the in-session remembered pane; the synced value only seeds
        // tabs we have not seen in this session.
        focusedPaneId: prevTab?.focusedPaneId ?? treeTab.focusedPaneId ?? null,
      }
    })

    const prevFocusedTabStillExists = prevWs?.focusedTabId != null && tabs.some(t => t.id === prevWs.focusedTabId)
    return { id: project.id, name: project.name, customName: project.customName, tabs, focusedTabId: prevFocusedTabStillExists ? prevWs!.focusedTabId : project.focusedTabId ?? tabs[0]?.id ?? null, focusedPaneId: null, activeEnvironmentId: project.activeEnvironmentId }
  })
}

export function ProjectsProvider({ children }: { children: React.ReactNode }) {
  const { tree, isReady } = useProjectsTree()
  const isInitialMount = useRef(true)
  const prevTreeJsonRef = useRef<string>('')

  useLayoutEffect(() => {
    if (!isReady) return

    const nextJson = JSON.stringify(tree)

    if (isInitialMount.current) {
      isInitialMount.current = false
      prevTreeJsonRef.current = nextJson
      const store = useLayoutStore.getState()
      const next = treeToStore(tree, store.projects)
      const currentFocused = store.focusedPaneId
      let focusedWs = store.focusedWs
      let focusedPaneId: number | null = null

      if (next.length > 0) {
        if (focusedWs >= next.length) focusedWs = 0
        const project = next[focusedWs]
        if (project) {
          focusedPaneId = currentFocused != null && getActivePanes(project).some(p => p.id === currentFocused)
            ? currentFocused
            : focusedPaneFor(project)
        }
      }

      useLayoutStore.setState({ projects: next, focusedWs, focusedPaneId })
      return
    }

    if (nextJson === prevTreeJsonRef.current) return
    prevTreeJsonRef.current = nextJson

    const prevState = useLayoutStore.getState()
    const next = treeToStore(tree, prevState.projects)
    const currentFocused = prevState.focusedPaneId
    // A create action asks for its new project to be focused; apply that once
    // the tree actually contains the project.
    const pendingFocusIdx = prevState.pendingFocusProjectId != null
      ? next.findIndex(p => p.id === prevState.pendingFocusProjectId)
      : -1
    let focusedWs = pendingFocusIdx >= 0 ? pendingFocusIdx : prevState.focusedWs
    let focusedPaneId: number | null = null

    if (next.length > 0) {
      if (focusedWs >= next.length) focusedWs = 0
      const project = next[focusedWs]
      if (project) {
        const paneExists = getActivePanes(project).some(p => p.id === currentFocused)
        if (pendingFocusIdx >= 0) {
          focusedPaneId = focusedPaneFor(project)
        } else if (paneExists) {
          focusedPaneId = currentFocused
        } else if (currentFocused != null) {
          focusedPaneId = findNearestPaneId(prevState, next, focusedWs, currentFocused)
        } else {
          const ws = useConnectionStore.getState().activeWorkspace
          const wsPaneId = ws?.focusedPaneId
          if (wsPaneId != null && getActivePanes(project).some(p => p.id === wsPaneId)) {
            focusedPaneId = wsPaneId
          } else {
            focusedPaneId = focusedPaneFor(project)
          }
        }
      }
    }

    useLayoutStore.setState({
      projects: next,
      focusedWs,
      focusedPaneId,
      pendingFocusProjectId: pendingFocusIdx >= 0 ? null : prevState.pendingFocusProjectId,
    })
  }, [tree, isReady])

  return <>{children}</>
}
