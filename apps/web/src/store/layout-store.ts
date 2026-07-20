import { create } from 'zustand'
import { paneApi } from '@/lib/api'
import { invalidateQueries } from '@/lib/queries'

// ─── Types ────────────────────────────────────────────────────────────────────

export type PaneKind = string

export interface Column {
  id: string
  width: number
}

export interface Pane {
  id: number
  title: string
  kind: PaneKind
  icon?: string | null
  cwd?: string
  columnId: string
  rowIndex: number
  height: number
}

export interface Tab {
  id: number
  name: string
  columns: Column[]
  panes: Pane[]
}

export interface Project {
  id: number
  name: string
  customName: boolean
  tabs: Tab[]
  focusedTabId?: number | null
  focusedPaneId?: number | null
  activeEnvironmentId?: number | null
}

export type DropZone = 'top' | 'bottom' | 'left' | 'right'

export interface PaneDragTarget {
  wsIdx: number
  columnId: string
  rowIdx: number
  zone: DropZone
}

export interface DragState {
  wsIdx: number
  paneId: number
}

export interface PaneResizeDrag {
  wsIdx: number
  paneId: number
  columnId: string
  startY: number
  startHeights: number[]
}

export interface ColumnResizeDrag {
  wsIdx: number
  columnId: string
  startX: number
  startWidth: number
}

// ─── Local column ID ──────────────────────────────────────────────────────────

const COL_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const COL_ID_LEN = 8

export const newColumnId = (): string => {
  const buf = new Uint8Array(COL_ID_LEN)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf)
  } else {
    for (let i = 0; i < COL_ID_LEN; i++) buf[i] = Math.floor(Math.random() * 256)
  }
  let out = ''
  for (let i = 0; i < COL_ID_LEN; i++) out += COL_ID_ALPHABET[buf[i]! % COL_ID_ALPHABET.length]
  return out
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getColumnPanes(panes: Pane[], columnId: string): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

function getActiveTab(project: Project): Tab | undefined {
  if (project.tabs.length === 0) return undefined
  const tabId= project.focusedTabId
  if (tabId != null) {
    return project.tabs.find(t => t.id === tabId) ?? project.tabs[0]
  }
  return project.tabs[0]
}

/** Get the active tab's columns. For backward compatibility in components. */
export function getActiveColumns(project: Project): Column[] {
  return getActiveTab(project)?.columns ?? []
}

/** Get the active tab's panes. For backward compatibility in components. */
export function getActivePanes(project: Project): Pane[] {
  return getActiveTab(project)?.panes ?? []
}

// ─── Persist helpers ──────────────────────────────────────────────────────────

function persistTabPanes(tabId: number, paneIds: number[]) {
  const s = useLayoutStore.getState()
  const project = s.projects[s.focusedWs]
  if (!project) return
  const tab = getActiveTab(project)
  if (!tab || tab.id !== tabId) return
  for (const pid of paneIds) {
    const pane = tab.panes.find(p => p.id === pid)
    if (!pane) continue
    const colIdx = tab.columns.findIndex(c => c.id === pane.columnId)
    if (colIdx === -1) continue
    const col = tab.columns[colIdx]
    paneApi.update(pane.id, {
      columnIdx: colIdx,
      rowIdx: pane.rowIndex,
      height: pane.height,
      width: col?.width,
    }).catch(() => {})
  }
  invalidateQueries({ queryKey: ['panes', tabId] })
}

function persistColumnWidth(tabId: number, columnId: string) {
  const s = useLayoutStore.getState()
  const project = s.projects[s.focusedWs]
  if (!project) return
  const tab = getActiveTab(project)
  if (!tab || tab.id !== tabId) return
  const col = tab.columns.find(c => c.id === columnId)
  if (!col) return
  const colPaneIds = tab.panes.filter(p => p.columnId === columnId).map(p => p.id)
  for (const pid of colPaneIds) {
    paneApi.update(pid, { width: col.width }).catch(() => {})
  }
}

// ─── Factory helpers ──────────────────────────────────────────────────────────

export const makePane = (kind: PaneKind = 'terminal', title?: string): Pane => ({
  id: 0,
  title: title ?? "",
  kind,
  columnId: '',
  rowIndex: 0,
  height: 1,
})

// ─── Store interface ──────────────────────────────────────────────────────────

interface LayoutState {
  projects: Project[]
  focusedWs: number
  focusedPaneId: number | null

  // Drag state
  dragState: DragState | null
  dragTarget: PaneDragTarget | null
  paneResizeDrag: PaneResizeDrag | null
  columnResizeDrag: ColumnResizeDrag | null
  resizingPaneIds: Set<number>

  // ── Project actions
  selectProject: (wsIdx: number) => void

  // ── Tab actions
  selectTab: (tabId: number) => void

  // ── Pane actions
  focusPaneById: (paneId: number) => void
  focusNewPane: (projectId: number, columnId: string, rowIndex: number, paneId: number) => void

  // ── Resize actions
  setPaneResizeDrag: (drag: PaneResizeDrag | null) => void
  setColumnResizeDrag: (drag: ColumnResizeDrag | null) => void
  applyPaneResize: (wsIdx: number, paneId: number, newHeight: number) => void
  applyColumnResize: (wsIdx: number, columnId: string, newWidth: number) => void
  commitResize: () => void
  adjustPaneHeight: (wsIdx: number, paneId: number, delta: number) => void

  // ── Pane reorder actions
  movePaneUp: (wsIdx: number, paneId: number) => void
  movePaneDown: (wsIdx: number, paneId: number) => void
  movePaneLeft: (wsIdx: number, paneId: number) => void
  movePaneRight: (wsIdx: number, paneId: number) => void

  // ── Drag reorder actions
  reorderProjects: (fromIndex: number, toIndex: number) => void
  reorderInColumn: (wsIdx: number, columnId: string, fromRow: number, toRow: number) => void

  // ── Drag & drop
  setDragState: (drag: DragState | null) => void
  setDragTarget: (target: PaneDragTarget | null) => void
  dropPane: () => void

  // ── Overview
  overviewOpen: boolean
  overviewSelection: { wsIdx: number; columnId: string; rowIdx: number } | null
  toggleOverview: () => void
  openOverview: () => void
  closeOverview: (commit?: boolean) => void
  setOverviewSelection: (sel: { wsIdx: number; columnId: string; rowIdx: number } | null) => void
  moveOverviewSelection: (axis: 'ws' | 'column' | 'pane', dir: -1 | 1) => void
  selectPrevProject: () => void
  selectNextProject: () => void
  selectProjectByIndex: (idx: number) => void
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useLayoutStore = create<LayoutState>((set, get) => ({
  projects: [],
  focusedWs: 0,
  focusedPaneId: null,
  dragState: null,
  dragTarget: null,
  paneResizeDrag: null,
  columnResizeDrag: null,
  resizingPaneIds: new Set(),
  overviewOpen: false,
  overviewSelection: null,

  // ── Project ─────────────────────────────────────────────────────────────

  selectProject: (wsIdx) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      const pane = tab?.panes[0]
      const focusedPaneId = pane?.id ?? null
      return { focusedWs: wsIdx, focusedPaneId }
    }),

  selectTab: (tabId) =>
    set(s => {
      const project = s.projects[s.focusedWs]
      if (!project) return s
      const tab= project.tabs.find(t => t.id === tabId)
      if (!tab) return s
      const pane = tab.panes[0]
      const focusedPaneId = pane?.id ?? null
      return {
        projects: s.projects.map((w, wi) =>
          wi === s.focusedWs ? { ...w, focusedTabId: tabId } : w
        ),
        focusedPaneId,
      }
    }),

  // ── Pane ──────────────────────────────────────────────────────────────────

  focusPaneById: (paneId) =>
    set(s => {
      if (s.focusedPaneId === paneId) return s
      for (let wi = 0; wi < s.projects.length; wi++) {
        const w = s.projects[wi]
        if (!w) continue
        for (const tab of w.tabs) {
          const pi = tab.panes.findIndex(p => p.id === paneId)
          if (pi !== -1) {
            return { focusedWs: wi, focusedPaneId: paneId, projects: s.projects.map((ww, wii) => wii === wi ? { ...ww, focusedTabId: tab.id } : ww) }
          }
        }
      }
      return s
    }),

  focusNewPane: (projectId, _columnId, _rowIndex, paneId) =>
    set(s => {
      const wsIdx = s.projects.findIndex(w => w.id === projectId)
      if (wsIdx === -1) return { focusedPaneId: paneId }
      return { focusedWs: wsIdx, focusedPaneId: paneId }
    }),

  // ── Resize ────────────────────────────────────────────────────────────────

  setPaneResizeDrag: (drag) => {
    if (drag) {
      const s = useLayoutStore.getState()
      const project = s.projects[drag.wsIdx]
      if (project) {
        const tab = getActiveTab(project)
        if (tab) {
          const colPanes = getColumnPanes(tab.panes, drag.columnId)
          const ids = colPanes.map(p => p.id)
          set({ paneResizeDrag: drag, resizingPaneIds: new Set(ids) })
          return
        }
      }
    }
    set({ paneResizeDrag: drag })
  },
  setColumnResizeDrag: (drag) => set({ columnResizeDrag: drag }),

  commitResize: () => {
    const { resizingPaneIds, paneResizeDrag, columnResizeDrag } = get()

    // Pane resize: persist pane positions/heights + column widths
    if (resizingPaneIds.size > 0) {
      const drag = paneResizeDrag || columnResizeDrag
      if (drag) {
        const project = get().projects[drag.wsIdx]
        if (project) {
          const tab = getActiveTab(project)
          if (tab) {
            for (const pid of resizingPaneIds) {
              persistTabPanes(tab.id, [pid])
            }
            if (columnResizeDrag) {
              persistColumnWidth(tab.id, columnResizeDrag.columnId)
            }
          }
        }
      }
      set({ resizingPaneIds: new Set() })
      return
    }

    // Column-only resize: persist column width to all panes in that column
    if (!paneResizeDrag && columnResizeDrag) {
      const project = get().projects[columnResizeDrag.wsIdx]
      if (project) {
        const tab = getActiveTab(project)
        if (tab) {
          persistColumnWidth(tab.id, columnResizeDrag.columnId)
        }
      }
    }
  },

  applyPaneResize: (wsIdx, paneId, newHeight) => {
    set(s => ({
      projects: s.projects.map((w, wi) => {
        if (wi !== wsIdx) return w
        const tab = getActiveTab(w)
        if (!tab) return w
        const pi = tab.panes.findIndex(p => p.id === paneId)
        if (pi === -1) return w
        const panes = [...tab.panes]
        panes[pi] = { ...panes[pi]!, height: Math.max(0.1, newHeight) }
        const newTab = { ...tab, panes }
        return { ...w, tabs: w.tabs.map(t => t.id === tab.id ? newTab : t) }
      }),
    }))
  },

  applyColumnResize: (wsIdx, columnId, newWidth) => {
    set(s => ({
      projects: s.projects.map((w, wi) => {
        if (wi !== wsIdx) return w
        const tab = getActiveTab(w)
        if (!tab) return w
        const ci = tab.columns.findIndex(c => c.id === columnId)
        if (ci === -1) return w
        const columns = [...tab.columns]
        columns[ci] = { ...columns[ci]!, width: Math.max(0.05, Math.min(1, newWidth)) }
        const newTab = { ...tab, columns }
        return { ...w, tabs: w.tabs.map(t => t.id === tab.id ? newTab : t) }
      }),
    }))
  },

  adjustPaneHeight: (wsIdx, paneId, delta) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s
      const pi = tab.panes.findIndex(p => p.id === paneId)
      if (pi === -1) return s
      const pane = tab.panes[pi]!
      const colPanes = getColumnPanes(tab.panes, pane.columnId)
      if (colPanes.length < 2) return s
      const rowIdx = colPanes.findIndex(p => p.id === paneId)
      const adjPane = rowIdx < colPanes.length - 1 ? colPanes[rowIdx + 1] : colPanes[rowIdx - 1]
      if (!adjPane) return s
      const newVal = pane.height + delta
      const total = colPanes.reduce((s, p) => s + p.height, 0)
      const min = total * 0.1
      if (newVal < min || adjPane.height - delta < min) return s
      const panes = [...tab.panes]
      const pi2 = panes.findIndex(p => p.id === adjPane.id)
      panes[pi] = { ...pane, height: newVal }
      panes[pi2] = { ...adjPane, height: adjPane.height - delta }
      const newTab = { ...tab, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      setTimeout(() => persistTabPanes(tab.id, [paneId, adjPane.id]), 0)
      return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs) }
    }),

  // ── Drag & drop ───────────────────────────────────────────────────────────

  setDragState: (drag) => set({ dragState: drag }),
  setDragTarget: (target) => set({ dragTarget: target }),

  dropPane: () => {
    const { dragState, dragTarget, projects } = get()
    if (!dragState || !dragTarget) {
      set({ dragState: null, dragTarget: null })
      return
    }

    const { wsIdx: sWs, paneId } = dragState
    const { wsIdx: tWs, columnId: tCol, rowIdx: tRow, zone } = dragTarget

    if (sWs !== tWs) {
      set({ dragState: null, dragTarget: null })
      return
    }

    const project = projects[sWs]
    if (!project) { set({ dragState: null, dragTarget: null }); return }
    const tab = getActiveTab(project)
    if (!tab) { set({ dragState: null, dragTarget: null }); return }

    const srcPi = tab.panes.findIndex(p => p.id === paneId)
    if (srcPi === -1) { set({ dragState: null, dragTarget: null }); return }

    const srcPane = tab.panes[srcPi]!
    const srcCol = srcPane.columnId

    if (srcCol === tCol) {
      // Left/Right zone within same column: create a new column
      if (zone === 'left' || zone === 'right') {
        const newColId = newColumnId()
        const srcColIdx = tab.columns.findIndex(c => c.id === srcCol)
        const insertIdx = zone === 'left' ? srcColIdx : srcColIdx + 1
        const newCol: Column = { id: newColId, width: 0.5 }

        const panes = [...tab.panes]
        const srcIdx = panes.findIndex(p => p.id === paneId)
        panes[srcIdx] = { ...panes[srcIdx]!, columnId: newColId, rowIndex: 0, height: 1 }

        // Reindex remaining panes in source column
        const remaining = getColumnPanes(panes, srcCol).filter(p => p.id !== paneId)
        for (let i = 0; i < remaining.length; i++) {
          const idx = panes.findIndex(p => p.id === remaining[i]!.id)
          const existing = tab.panes.find(p => p.id === remaining[i]!.id)
          panes[idx] = { ...remaining[i]!, rowIndex: i, height: existing?.height ?? 1 }
        }

        const newColumns = [...tab.columns.slice(0, insertIdx), newCol, ...tab.columns.slice(insertIdx)]
        const newTab = { ...tab, columns: newColumns, panes }
        const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
        const affectedIds = [paneId, ...remaining.map(p => p.id)]
        set({ projects: [...projects.slice(0, sWs), newWs, ...projects.slice(sWs + 1)], focusedPaneId: paneId, dragState: null, dragTarget: null })
        persistTabPanes(tab.id, affectedIds)
        return
      }

      // Top/Bottom zone: reorder within column
      const srcRow = srcPane.rowIndex
      if (srcRow === tRow && zone === 'top') {
        set({ dragState: null, dragTarget: null })
        return
      }

      const panes = [...tab.panes]
      const srcIdx = panes.findIndex(p => p.id === paneId)
      panes[srcIdx] = { ...panes[srcIdx]!, rowIndex: tRow + (zone === 'bottom' ? 1 : 0) }

      const colPanes = getColumnPanes(panes, tCol)
      for (const cp of colPanes) {
        if (cp.id === paneId) continue
        const idx = panes.findIndex(p => p.id === cp.id)
        let newRi = cp.rowIndex
        if (zone === 'top' && cp.rowIndex >= tRow && cp.id !== paneId) newRi++
        else if (zone === 'bottom' && cp.rowIndex > tRow && cp.id !== paneId) newRi++
        if (newRi !== cp.rowIndex) panes[idx] = { ...cp, rowIndex: newRi }
      }

      const reindexed = getColumnPanes(panes, tCol)
      const affectedIds: number[] = []
      for (let i = 0; i < reindexed.length; i++) {
        const idx = panes.findIndex(p => p.id === reindexed[i]!.id)
        const existing = tab.panes.find(p => p.id === reindexed[i]!.id)
        panes[idx] = { ...panes[idx]!, rowIndex: i, height: existing?.height ?? 1 }
        affectedIds.push(reindexed[i]!.id)
      }

      const newTab = { ...tab, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      set({ projects: [...projects.slice(0, sWs), newWs, ...projects.slice(sWs + 1)], focusedPaneId: paneId, dragState: null, dragTarget: null })
      persistTabPanes(tab.id, affectedIds)
      return
    }

    const panes = [...tab.panes]
    const srcIdx = panes.findIndex(p => p.id === paneId)

    // Left/Right zone: create a new column and move pane there
    if (zone === 'left' || zone === 'right') {
      const newColId = newColumnId()
      const targetColIdx = tab.columns.findIndex(c => c.id === tCol)
      const insertIdx = zone === 'left' ? targetColIdx : targetColIdx + 1
      const newCol: Column = { id: newColId, width: 0.5 }

      panes[srcIdx] = { ...panes[srcIdx]!, columnId: newColId, rowIndex: 0, height: 1 }

      // Reindex remaining panes in source column
      const remaining = getColumnPanes(panes, srcCol).filter(p => p.id !== paneId)
      for (let i = 0; i < remaining.length; i++) {
        const idx = panes.findIndex(p => p.id === remaining[i]!.id)
        const existing = tab.panes.find(p => p.id === remaining[i]!.id)
        panes[idx] = { ...remaining[i]!, rowIndex: i, height: existing?.height ?? 1 }
      }

      let newColumns = [...tab.columns.slice(0, insertIdx), newCol, ...tab.columns.slice(insertIdx)]
      // Remove source column if empty and there are other columns
      if (remaining.length === 0 && tab.columns.length > 1) {
        newColumns = newColumns.filter(c => c.id !== srcCol)
      }

      const newTab = { ...tab, columns: newColumns, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      const affectedIds = [paneId, ...remaining.map(p => p.id)]
      set({ projects: [...projects.slice(0, sWs), newWs, ...projects.slice(sWs + 1)], focusedPaneId: paneId, dragState: null, dragTarget: null })
      persistTabPanes(tab.id, affectedIds)
      return
    }

    // Top/Bottom zone: merge into target column
    const targetColPanes = getColumnPanes(panes, tCol)
    const insertRow = zone === 'top' ? tRow : tRow + 1

    panes[srcIdx] = { ...panes[srcIdx]!, columnId: tCol, rowIndex: insertRow }

    for (const tp of targetColPanes) {
      const idx = panes.findIndex(p => p.id === tp.id)
      if (tp.rowIndex >= insertRow && tp.id !== paneId) {
        panes[idx] = { ...tp, rowIndex: tp.rowIndex + 1 }
      }
    }

    const newColPanes = getColumnPanes(panes, tCol)
    const affectedIds: number[] = []
    for (let i = 0; i < newColPanes.length; i++) {
      const idx = panes.findIndex(p => p.id === newColPanes[i]!.id)
      const existing = tab.panes.find(p => p.id === newColPanes[i]!.id)
      panes[idx] = { ...panes[idx]!, rowIndex: i, height: existing?.height ?? 1 }
      affectedIds.push(newColPanes[i]!.id)
    }

    const srcColPanes = panes.filter(p => p.columnId === srcCol && p.id !== paneId)
    for (const cp of srcColPanes) {
      const idx = panes.findIndex(p => p.id === cp.id)
      if (idx !== -1) {
        const existing = tab.panes.find(p => p.id === cp.id)
        panes[idx] = { ...panes[idx]!, height: existing?.height ?? 1 }
      }
    }
    let newColumns = tab.columns
    if (srcColPanes.length === 0 && tab.columns.length > 1) {
      newColumns = tab.columns.filter(c => c.id !== srcCol)
    }

    const newTab = { ...tab, columns: newColumns, panes }
    const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
    set({ projects: [...projects.slice(0, sWs), newWs, ...projects.slice(sWs + 1)], focusedPaneId: paneId, dragState: null, dragTarget: null })
    persistTabPanes(tab.id, affectedIds)
  },

  // ── Pane reorder ─────────────────────────────────────────────────────────

  movePaneUp: (wsIdx, paneId) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s
      const pi = tab.panes.findIndex(p => p.id === paneId)
      if (pi === -1) return s
      const pane = tab.panes[pi]!
      const colPanes = getColumnPanes(tab.panes, pane.columnId)
      const rowIdx = colPanes.findIndex(p => p.id === paneId)
      if (rowIdx <= 0) return s
      const above = colPanes[rowIdx - 1]!
      const panes = [...tab.panes]
      panes[pi] = { ...pane, rowIndex: rowIdx - 1 }
      const ai = panes.findIndex(p => p.id === above.id)
      panes[ai] = { ...above, rowIndex: rowIdx }
      const newTab = { ...tab, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      const affectedIds = [paneId, above.id]
      setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
      return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs), focusedPaneId: paneId }
    }),

  movePaneDown: (wsIdx, paneId) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s
      const pi = tab.panes.findIndex(p => p.id === paneId)
      if (pi === -1) return s
      const pane = tab.panes[pi]!
      const colPanes = getColumnPanes(tab.panes, pane.columnId)
      const rowIdx = colPanes.findIndex(p => p.id === paneId)
      if (rowIdx >= colPanes.length - 1) return s
      const below = colPanes[rowIdx + 1]!
      const panes = [...tab.panes]
      panes[pi] = { ...pane, rowIndex: rowIdx + 1 }
      const bi = panes.findIndex(p => p.id === below.id)
      panes[bi] = { ...below, rowIndex: rowIdx }
      const newTab = { ...tab, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      const affectedIds = [paneId, below.id]
      setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
      return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs), focusedPaneId: paneId }
    }),

  movePaneLeft: (wsIdx, paneId) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s
      const pi = tab.panes.findIndex(p => p.id === paneId)
      if (pi === -1) return s
      const pane = tab.panes[pi]!
      const colIdx = tab.columns.findIndex(c => c.id === pane.columnId)
      const srcColPanes = getColumnPanes(tab.panes, pane.columnId)
      const panes = [...tab.panes]
      if (srcColPanes.length > 1) {
        const newColId = newColumnId()
        const newCol: Column = { id: newColId, width: 0.5 }
        const insertIdx = colIdx
        const newColumns = [...tab.columns.slice(0, insertIdx), newCol, ...tab.columns.slice(insertIdx)]
        panes[pi] = { ...pane, columnId: newColId, rowIndex: 0, height: 1 }
        const remaining = getColumnPanes(panes, pane.columnId)
        for (let i = 0; i < remaining.length; i++) {
          const idx = panes.findIndex(p => p.id === remaining[i]!.id)
          const existing = tab.panes.find(p => p.id === remaining[i]!.id)
          panes[idx] = { ...remaining[i]!, rowIndex: i, height: existing?.height ?? 1 }
        }
        const newTab = { ...tab, columns: newColumns, panes }
        const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
        const affectedIds = [paneId, ...remaining.map(p => p.id)]
        setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
        return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs), focusedPaneId: paneId }
      }
      if (colIdx <= 0) return s
      const targetCol = tab.columns[colIdx - 1]!
      const targetColPanes = getColumnPanes(panes, targetCol.id)
      const newRow = targetColPanes.length
      panes[pi] = { ...pane, columnId: targetCol.id, rowIndex: newRow }
      for (const cp of [...targetColPanes, { ...pane, columnId: targetCol.id, rowIndex: newRow }]) {
        const idx = panes.findIndex(p => p.id === cp.id)
        if (idx !== -1) {
          const existing = tab.panes.find(p => p.id === cp.id)
          panes[idx] = { ...panes[idx]!, height: existing?.height ?? 1 }
        }
      }
      const columns = tab.columns.filter(c => c.id !== pane.columnId)
      const newTab = { ...tab, columns, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      const affectedIds = [paneId, ...targetColPanes.map(p => p.id)]
      setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
      return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs), focusedPaneId: paneId }
    }),

  movePaneRight: (wsIdx, paneId) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s
      const pi = tab.panes.findIndex(p => p.id === paneId)
      if (pi === -1) return s
      const pane = tab.panes[pi]!
      const colIdx = tab.columns.findIndex(c => c.id === pane.columnId)
      const srcColPanes = getColumnPanes(tab.panes, pane.columnId)
      const panes = [...tab.panes]
      if (srcColPanes.length > 1) {
        const newColId = newColumnId()
        const newCol: Column = { id: newColId, width: 0.5 }
        const insertIdx = colIdx + 1
        const newColumns = [...tab.columns.slice(0, insertIdx), newCol, ...tab.columns.slice(insertIdx)]
        panes[pi] = { ...pane, columnId: newColId, rowIndex: 0, height: 1 }
        const remaining = getColumnPanes(panes, pane.columnId)
        for (let i = 0; i < remaining.length; i++) {
          const idx = panes.findIndex(p => p.id === remaining[i]!.id)
          const existing = tab.panes.find(p => p.id === remaining[i]!.id)
          panes[idx] = { ...remaining[i]!, rowIndex: i, height: existing?.height ?? 1 }
        }
        const newTab = { ...tab, columns: newColumns, panes }
        const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
        const affectedIds = [paneId, ...remaining.map(p => p.id)]
        setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
        return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs), focusedPaneId: paneId }
      }
      if (colIdx >= tab.columns.length - 1) return s
      const targetCol = tab.columns[colIdx + 1]!
      const targetColPanes = getColumnPanes(panes, targetCol.id)
      const newRow = targetColPanes.length
      panes[pi] = { ...pane, columnId: targetCol.id, rowIndex: newRow }
      for (const cp of [...targetColPanes, { ...pane, columnId: targetCol.id, rowIndex: newRow }]) {
        const idx = panes.findIndex(p => p.id === cp.id)
        if (idx !== -1) {
          const existing = tab.panes.find(p => p.id === cp.id)
          panes[idx] = { ...panes[idx]!, height: existing?.height ?? 1 }
        }
      }
      const columns = tab.columns.filter(c => c.id !== pane.columnId)
      const newTab = { ...tab, columns, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      const affectedIds = [paneId, ...targetColPanes.map(p => p.id)]
      setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
      return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs), focusedPaneId: paneId }
    }),

  // ── Drag reorder ──────────────────────────────────────────────────────────

  reorderProjects: (fromIndex, toIndex) =>
    set(s => {
      const projects = [...s.projects]
      const [moved] = projects.splice(fromIndex, 1)
      projects.splice(toIndex, 0, moved)
      const focusedWs = s.focusedWs === fromIndex
        ? toIndex
        : s.focusedWs > fromIndex && s.focusedWs <= toIndex
          ? s.focusedWs - 1
          : s.focusedWs < fromIndex && s.focusedWs >= toIndex
            ? s.focusedWs + 1
            : s.focusedWs
      return { projects, focusedWs }
    }),

  reorderInColumn: (wsIdx, columnId, fromRow, toRow) =>
    set(s => {
      const project = s.projects[wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s
      const panes = [...tab.panes]
      const colPanes = getColumnPanes(panes, columnId)
      if (fromRow < 0 || fromRow >= colPanes.length || toRow < 0 || toRow >= colPanes.length) return s
      const movedPane = colPanes[fromRow]!
      const displacedPane = colPanes[toRow]!
      const movedIdx = panes.findIndex(p => p.id === movedPane.id)
      const displacedIdx = panes.findIndex(p => p.id === displacedPane.id)
      panes[movedIdx] = { ...movedPane, rowIndex: toRow }
      panes[displacedIdx] = { ...displacedPane, rowIndex: fromRow }
      const reordered = getColumnPanes(panes, columnId)
      for (let i = 0; i < reordered.length; i++) {
        const idx = panes.findIndex(p => p.id === reordered[i]!.id)
        const existing = tab.panes.find(p => p.id === reordered[i]!.id)
        panes[idx] = { ...panes[idx]!, rowIndex: i, height: existing?.height ?? 1 }
      }
      const newTab = { ...tab, panes }
      const newWs = { ...project, tabs: project.tabs.map(t => t.id === tab.id ? newTab : t) }
      const affectedIds = [movedPane.id, displacedPane.id]
      setTimeout(() => persistTabPanes(tab.id, affectedIds), 0)
      return { projects: s.projects.map((w, wi) => wi !== wsIdx ? w : newWs) }
    }),

  // ── Overview ──────────────────────────────────────────────────────────────

  toggleOverview: () =>
    set(s => {
      if (s.overviewOpen) return { overviewOpen: false, overviewSelection: null }
      if (s.projects.length === 0) return s
      const project = s.projects[s.focusedWs]!
      const tab = getActiveTab(project)
      const focusedPane = tab?.panes.find(p => p.id === s.focusedPaneId)
      const columnId = focusedPane?.columnId ?? tab?.columns[0]?.id ?? ''
      const rowIdx = focusedPane?.rowIndex ?? 0
      return { overviewOpen: true, overviewSelection: { wsIdx: s.focusedWs, columnId, rowIdx } }
    }),

  openOverview: () =>
    set(s => {
      if (s.overviewOpen || s.projects.length === 0) return s
      const project = s.projects[s.focusedWs]!
      const tab = getActiveTab(project)
      const focusedPane = tab?.panes.find(p => p.id === s.focusedPaneId)
      const columnId = focusedPane?.columnId ?? tab?.columns[0]?.id ?? ''
      const rowIdx = focusedPane?.rowIndex ?? 0
      return { overviewOpen: true, overviewSelection: { wsIdx: s.focusedWs, columnId, rowIdx } }
    }),

  closeOverview: (commit = true) => {
    const { overviewOpen, overviewSelection } = get()
    if (!overviewOpen) return
    if (commit && overviewSelection) {
      const { wsIdx, columnId, rowIdx } = overviewSelection
      const project = get().projects[wsIdx]
      const tab = project ? getActiveTab(project) : undefined
      const pane = tab?.panes.find(p => p.columnId === columnId && p.rowIndex === rowIdx)
      if (!pane) {
        set({ overviewOpen: false, overviewSelection: null })
        return
      }
      set({ focusedWs: wsIdx, focusedPaneId: pane.id, overviewOpen: false, overviewSelection: null })
    } else {
      set({ overviewOpen: false, overviewSelection: null })
    }
  },

  setOverviewSelection: (sel) => set({ overviewSelection: sel }),

  moveOverviewSelection: (axis, dir) =>
    set(s => {
      if (!s.overviewSelection) return s
      const sel = { ...s.overviewSelection }
      const project = s.projects[sel.wsIdx]
      if (!project) return s
      const tab = getActiveTab(project)
      if (!tab) return s

      if (axis === 'ws') {
        const next = sel.wsIdx + dir
        if (next < 0 || next >= s.projects.length) return s
        const newWs = s.projects[next]!
        const newTab = getActiveTab(newWs)
        sel.wsIdx = next
        sel.columnId = newTab?.columns[0]?.id ?? ''
        sel.rowIdx = 0
      } else if (axis === 'column') {
        const ci = tab.columns.findIndex(c => c.id === sel.columnId)
        const nextCi = ci + dir
        if (nextCi < 0 || nextCi >= tab.columns.length) return s
        sel.columnId = tab.columns[nextCi]!.id
        sel.rowIdx = 0
      } else {
        const colPanes = getColumnPanes(tab.panes, sel.columnId)
        const next = sel.rowIdx + dir
        if (next < 0 || next >= colPanes.length) return s
        sel.rowIdx = next
      }
      return { overviewSelection: sel }
    }),

  selectPrevProject: () => {
    const { focusedWs, projects } = get()
    if (focusedWs <= 0) return
    const project = projects[focusedWs - 1]!
    const tab = getActiveTab(project)
    const pane = tab?.panes[0]
    const focusedPaneId = pane?.id ?? null
    set({ focusedWs: focusedWs - 1, focusedPaneId })
  },

  selectNextProject: () => {
    const { focusedWs, projects } = get()
    if (focusedWs >= projects.length - 1) return
    const project = projects[focusedWs + 1]!
    const tab = getActiveTab(project)
    const pane = tab?.panes[0]
    const focusedPaneId = pane?.id ?? null
    set({ focusedWs: focusedWs + 1, focusedPaneId })
  },

  selectProjectByIndex: (idx) => {
    const { projects } = get()
    if (idx < 0 || idx >= projects.length) return
    const project = projects[idx]!
    const tab = getActiveTab(project)
    const pane = tab?.panes[0]
    const focusedPaneId = pane?.id ?? null
    set({ focusedWs: idx, focusedPaneId })
  },

  // ─── Server sync ───────────────────────────────────────────────────────────

}))
