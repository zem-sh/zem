import { create } from 'zustand'

// ─── Re-export types & helpers for backward compatibility ─────────────────────
export type { PaneKind, Column, Pane, Tab, Session, DropZone, PaneDragTarget, DragState, PaneResizeDrag, ColumnResizeDrag } from './layout-types'
export type { OverviewSelection } from './layout-types'
export { getActiveTab, getActiveColumns, getActivePanes, paneAtSameRow } from './layout-helpers'

/**
 * Focus the pane one step before/after the focused pane in the active session
 * (no wrap-around at the ends). This is what Cmd+scroll cycles through and
 * what the tab bar's `<`/`>` navigation buttons trigger.
 */
export function cycleFocusedPane(direction: 1 | -1): boolean {
  const s = useLayoutStore.getState()
  const w = s.sessions[s.focusedWs]
  if (!w) return false
  const ids = getActivePanes(w).map(p => p.id)
  if (!ids.length) return false
  const cur = ids.indexOf(s.focusedPaneId ?? -1)
  if (cur === -1) return false
  const next = cur + direction
  if (next < 0 || next >= ids.length) return false
  s.focusPaneById(ids[next]!)
  return true
}

// ─── Internal imports ────────────────────────────────────────────────────────
import type { Column, Pane, Tab, Session, PaneDragTarget, DragState, PaneResizeDrag, ColumnResizeDrag, OverviewSelection } from './layout-types'
import {
  getActiveTab,
  getColumnPanes,
  getActivePanes,
  findTabForPane,
} from './layout-helpers'
import { layoutApi, sessionApi, tabApi } from '@/lib/api'
import type { LayoutSnapshot } from '@/lib/api'

// ─── Snapshot application ────────────────────────────────────────────────────
//
// The layout is server-authoritative. Every mutation returns a fresh
// `LayoutSnapshot`; applying it locally gives zero-latency convergence
// without a refetch, and `layout_changed` events from other clients apply
// the same path.

/** Map a server layout snapshot onto the store's session tree. */
export function applyLayoutSnapshot(snap: LayoutSnapshot) {
  const columns: Column[] = snap.columns.map(c => ({ id: c.id, width: c.width }))
  const panes: Pane[] = snap.panes.map(p => ({
    id: p.id,
    tabId: p.tab_id,
    title: p.resolved_name ?? p.name ?? '',
    kind: p.kind,
    icon: p.icon,
    cwd: p.cwd ?? undefined,
    extra: p.extra && typeof p.extra === 'object' ? (p.extra as Record<string, unknown>) : undefined,
    columnId: p.column_id ?? 0,
    rowIndex: p.row_idx,
    height: p.height ?? 1,
  }))

  useLayoutStore.setState(s => {
    let tabExists = false
    const sessions = s.sessions.map(w => ({
      ...w,
      tabs: w.tabs.map(t => {
        if (t.id !== snap.tab_id) return t
        tabExists = true
        // Focus belongs to the tab; ignore ids for panes that no longer exist.
        const tabFocusedPaneId = snap.focused_pane_id != null && panes.some(p => p.id === snap.focused_pane_id)
          ? snap.focused_pane_id
          : t.focusedPaneId ?? null
        return { ...t, columns, panes, focusedPaneId: tabFocusedPaneId }
      }),
    }))
    if (!tabExists) return s

    // Follow server focus only when it points at the focused session's active
    // tab (session focus may reference another tab).
    const focusedSession = sessions[s.focusedWs]
    const activeTab = focusedSession ? getActiveTab(focusedSession) : undefined
    let focusedPaneId = s.focusedPaneId
    let columnRows = s.columnRows
    if (activeTab && activeTab.id === snap.tab_id) {
      const snapFocus = snap.focused_pane_id
      if (snapFocus != null && snap.panes.some(p => p.id === snapFocus)) {
        focusedPaneId = snapFocus
      } else if (focusedPaneId != null && !activeTab.panes.some(p => p.id === focusedPaneId)) {
        // The focused pane was removed — the server is the authority on
        // focus, pick the first remaining pane as fallback.
        focusedPaneId = activeTab.panes[0]?.id ?? null
      }
      // Server-driven focus also updates the per-column row memory.
      const focusedPane = activeTab.panes.find(p => p.id === focusedPaneId)
      if (focusedPane?.columnId) {
        columnRows = { ...columnRows, [focusedPane.columnId]: focusedPane.rowIndex }
      }
    }
    return { sessions, focusedPaneId, columnRows }
  })
}

/** The pane a tab should focus: its remembered pane, else its first pane. */
function focusedPaneFor(tab: Tab | undefined): number | null {
  if (!tab) return null
  const remembered = tab.focusedPaneId
  if (remembered != null && tab.panes.some(p => p.id === remembered)) return remembered
  return tab.panes[0]?.id ?? null
}

/** Locate the tab + session a pane belongs to in the current store state. */
function findPaneTab(paneId: number): { wsIdx: number; tab: Tab } | null {
  const s = useLayoutStore.getState()
  for (let wi = 0; wi < s.sessions.length; wi++) {
    const session = s.sessions[wi]
    if (!session) continue
    const tab = findTabForPane(session, paneId)
    if (tab) return { wsIdx: wi, tab }
  }
  return null
}

function dispatchMove(wsIdx: number, paneId: number, direction: 'left' | 'right' | 'up' | 'down') {
  const session = useLayoutStore.getState().sessions[wsIdx]
  const tab = session ? findTabForPane(session, paneId) : undefined
  if (!tab) return
  layoutApi.movePane(tab.id, paneId, direction)
    .then(applyLayoutSnapshot)
    .catch(err => {
      console.error(`[layout] move ${direction} failed:`, err)
      refreshTabLayout(tab.id)
    })
}

function dispatchResizePane(wsIdx: number, paneId: number, height: number) {
  const session = useLayoutStore.getState().sessions[wsIdx]
  const tab = session ? findTabForPane(session, paneId) : undefined
  if (!tab) return
  layoutApi.resizePane(tab.id, paneId, height)
    .then(applyLayoutSnapshot)
    .catch(err => {
      // Revert the local resize preview to the authoritative server state.
      console.error('[layout] resize pane failed:', err)
      refreshTabLayout(tab.id)
    })
}

/** Refetch a tab's authoritative layout and apply it (reverts local previews). */
function refreshTabLayout(tabId: number) {
  layoutApi.get(tabId)
    .then(applyLayoutSnapshot)
    .catch(() => {})
}

// ─── Store interface ──────────────────────────────────────────────────────────

interface LayoutState {
  sessions: Session[]
  focusedWs: number
  focusedPaneId: number | null
  /** Session that must be focused as soon as the synced tree contains it. */
  pendingFocusSessionId: number | null
  /** Per-column remembered focus row: columnId → last focused row index. */
  columnRows: Record<number, number>

  // Drag state
  dragState: DragState | null
  dragTarget: PaneDragTarget | null
  paneResizeDrag: PaneResizeDrag | null
  columnResizeDrag: ColumnResizeDrag | null
  resizingPaneIds: Set<number>

  // ── Session actions
  selectSession: (wsIdx: number) => void
  focusSessionById: (sessionId: number) => void

  // ── Tab actions
  selectTab: (tabId: number) => void

  // ── Pane actions
  focusPaneById: (paneId: number, syncServer?: boolean) => void
  focusNewPane: (sessionId: number, columnId: number, rowIndex: number, paneId: number) => void

  // ── Resize actions
  setPaneResizeDrag: (drag: PaneResizeDrag | null) => void
  setColumnResizeDrag: (drag: ColumnResizeDrag | null) => void
  applyPaneResize: (wsIdx: number, paneId: number, newHeight: number) => void
  applyColumnResize: (wsIdx: number, columnId: number, newWidth: number) => void
  commitResize: () => void
  setColumnWidth: (wsIdx: number, columnId: number, newWidth: number) => void
  adjustPaneHeight: (wsIdx: number, paneId: number, delta: number) => void

  // ── Pane reorder actions
  movePaneUp: (wsIdx: number, paneId: number) => void
  movePaneDown: (wsIdx: number, paneId: number) => void
  movePaneLeft: (wsIdx: number, paneId: number) => void
  movePaneRight: (wsIdx: number, paneId: number) => void

  // ── Drag reorder actions
  reorderSessions: (fromIndex: number, toIndex: number) => void
  reorderInColumn: (wsIdx: number, columnId: number, fromRow: number, toRow: number) => void

  // ── Drag & drop
  setDragState: (drag: DragState | null) => void
  setDragTarget: (target: PaneDragTarget | null) => void
  dropPane: () => void

  // ── Overview
  overviewOpen: boolean
  overviewSelection: OverviewSelection | null
  toggleOverview: () => void
  openOverview: () => void
  closeOverview: (commit?: boolean) => void
  setOverviewSelection: (sel: OverviewSelection | null) => void
  moveOverviewSelection: (axis: 'ws' | 'column' | 'pane', dir: -1 | 1) => void
  selectPrevSession: () => void
  selectNextSession: () => void
  selectSessionByIndex: (idx: number) => void
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useLayoutStore = create<LayoutState>((set, get) => ({
    sessions: [],
    focusedWs: 0,
    focusedPaneId: null,
    pendingFocusSessionId: null,
    columnRows: {},
    dragState: null,
    dragTarget: null,
    paneResizeDrag: null,
    columnResizeDrag: null,
    resizingPaneIds: new Set(),
    overviewOpen: false,
    overviewSelection: null,

    // ── Session ─────────────────────────────────────────────────────────────

    selectSession: (wsIdx) => {
      const session = get().sessions[wsIdx]
      if (!session) return
      // The session remembers its focused tab, and that tab its focused pane.
      set({ focusedWs: wsIdx, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },

    focusSessionById: (sessionId) =>
      set(s => {
        const wsIdx = s.sessions.findIndex(w => w.id === sessionId)
        // Not synced yet (a brand-new session): the provider applies it once
        // the tree loads it.
        if (wsIdx === -1) return { pendingFocusSessionId: sessionId }
        const focusedPaneId = focusedPaneFor(getActiveTab(s.sessions[wsIdx]!))
        return { focusedWs: wsIdx, focusedPaneId, pendingFocusSessionId: null }
      }),

    selectTab: (tabId) => {
      const s = get()
      const session = s.sessions[s.focusedWs]
      const tab = session?.tabs.find(t => t.id === tabId)
      if (!session || !tab) return

      const previousTab = getActiveTab(session)
      const previousPaneId = s.focusedPaneId
      const focusedPaneId = focusedPaneFor(tab)

      set(state => ({
        sessions: state.sessions.map((w, wi) => {
          if (wi !== state.focusedWs) return w
          return {
            ...w,
            focusedTabId: tabId,
            tabs: w.tabs.map(t => {
              // The tab we are leaving remembers the pane it had focused.
              if (t.id === tabId) return { ...t, focusedPaneId }
              if (t.id === previousTab?.id && previousPaneId != null) {
                return { ...t, focusedPaneId: previousPaneId }
              }
              return t
            }),
          }
        }),
        focusedPaneId,
      }))

      // Persist what we left behind, so switching back restores it.
      if (previousTab && previousPaneId != null && previousTab.id !== tabId) {
        tabApi.setFocusedPane(previousTab.id, previousPaneId).catch(() => {})
      }
      sessionApi.setFocusedTab(session.id, tabId).catch(() => {})
    },

    // ── Pane ────────────────────────────────────────────────────────────────

    focusPaneById: (paneId, syncServer = true) => {
      let changed = false
      set(s => {
        if (s.focusedPaneId === paneId) return s
        for (let wi = 0; wi < s.sessions.length; wi++) {
          const w = s.sessions[wi]
          if (!w) continue
          for (const tab of w.tabs) {
            const pane = tab.panes.find(p => p.id === paneId)
            if (pane) {
              changed = true
              return {
                focusedWs: wi,
                focusedPaneId: paneId,
                // Remember this column's focus row so returning to it later
                // lands back here instead of the first pane.
                columnRows: pane.columnId
                  ? { ...s.columnRows, [pane.columnId]: pane.rowIndex }
                  : s.columnRows,
                sessions: s.sessions.map((ww, wii) => {
                  if (wii !== wi) return ww
                  return {
                    ...ww,
                    focusedTabId: tab.id,
                    tabs: ww.tabs.map(t =>
                      t.id === tab.id ? { ...t, focusedPaneId: paneId } : t
                    ),
                  }
                }),
              }
            }
          }
        }
        return s
      })
      // Mirror focus to the server so remote clients follow (fire-and-forget).
      if (!changed || !syncServer) return
      const located = findPaneTab(paneId)
      if (located) {
        layoutApi.focus(located.tab.id, paneId).catch(() => {})
      }
    },

    focusNewPane: (sessionId, _columnId, _rowIndex, paneId) =>
      set(s => {
        const wsIdx = s.sessions.findIndex(w => w.id === sessionId)
        if (wsIdx === -1) return { focusedPaneId: paneId }
        return { focusedWs: wsIdx, focusedPaneId: paneId }
      }),

    // ── Resize ──────────────────────────────────────────────────────────────

    setPaneResizeDrag: (drag) => {
      if (drag) {
        const s = useLayoutStore.getState()
        const session = s.sessions[drag.wsIdx]
        if (session) {
          const tab = getActiveTab(session)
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

    /** Live preview — local only. The authoritative commit happens in `commitResize`. */
    applyPaneResize: (wsIdx, paneId, newHeight) => {
      set(s => ({
        sessions: s.sessions.map((w, wi) => {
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

    /** Live preview — local only. */
    applyColumnResize: (wsIdx, columnId, newWidth) => {
      set(s => ({
        sessions: s.sessions.map((w, wi) => {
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

    /** Commit a finished resize: one atomic server call replacing the old N per-pane PUTs. */
    commitResize: () => {
      const { paneResizeDrag, columnResizeDrag, resizingPaneIds } = get()
      const s = get()

      if (paneResizeDrag) {
        const { wsIdx, paneId } = paneResizeDrag
        const session = s.sessions[wsIdx]
        const tab = session ? getActiveTab(session) : undefined
        const pane = tab?.panes.find(p => p.id === paneId)
        if (tab && pane) {
          dispatchResizePane(wsIdx, paneId, pane.height)
        }
      } else if (columnResizeDrag) {
        const { wsIdx, columnId } = columnResizeDrag
        const session = s.sessions[wsIdx]
        const tab = session ? getActiveTab(session) : undefined
        const col = tab?.columns.find(c => c.id === columnId)
        if (tab && col) {
          layoutApi.resizeColumn(tab.id, columnId, col.width)
            .then(applyLayoutSnapshot)
            .catch(err => {
              console.error('[layout] resize column failed:', err)
              refreshTabLayout(tab.id)
            })
        }
      }

      set({ resizingPaneIds: new Set(), paneResizeDrag: null, columnResizeDrag: null })
    },

    setColumnWidth: (wsIdx, columnId, newWidth) => {
      get().applyColumnResize(wsIdx, columnId, newWidth)
      const session = get().sessions[wsIdx]
      const tab = session ? getActiveTab(session) : undefined
      if (tab) {
        layoutApi.resizeColumn(tab.id, columnId, newWidth)
          .then(applyLayoutSnapshot)
          .catch(err => {
            console.error('[layout] set column width failed:', err)
            refreshTabLayout(tab.id)
          })
      }
    },

    adjustPaneHeight: (wsIdx, paneId, delta) => {
      const s = get()
      const session = s.sessions[wsIdx]
      const tab = session ? getActiveTab(session) : undefined
      if (!tab) return
      const pane = tab.panes.find(p => p.id === paneId)
      if (!pane) return
      const colPanes = getColumnPanes(tab.panes, pane.columnId)
      if (colPanes.length < 2) return
      const rowIdx = colPanes.findIndex(p => p.id === paneId)
      const adjPane = rowIdx < colPanes.length - 1 ? colPanes[rowIdx + 1] : colPanes[rowIdx - 1]
      if (!adjPane) return
      const newVal = pane.height + delta
      const total = colPanes.reduce((s, p) => s + p.height, 0)
      const min = total * 0.1
      if (newVal < min || adjPane.height - delta < min) return

      set(state => {
        const panes = [...tab.panes]
        const pi = panes.findIndex(p => p.id === paneId)
        const pi2 = panes.findIndex(p => p.id === adjPane.id)
        panes[pi] = { ...pane, height: newVal }
        panes[pi2] = { ...adjPane, height: adjPane.height - delta }
        const newTab = { ...tab, panes }
        const newWs = { ...session, tabs: session.tabs.map(t => t.id === tab.id ? newTab : t) }
        return { sessions: state.sessions.map((w, wi) => wi !== wsIdx ? w : newWs) }
      })

      dispatchResizePane(wsIdx, paneId, newVal)
    },

    // ── Drag & drop ─────────────────────────────────────────────────────────

    setDragState: (drag) => set({ dragState: drag }),
    setDragTarget: (target) => set({ dragTarget: target }),

    dropPane: () => {
      const { dragState, dragTarget } = get()
      if (!dragState || !dragTarget) {
        set({ dragState: null, dragTarget: null })
        return
      }
      const { wsIdx, paneId } = dragState
      const { columnId, rowIdx, zone } = dragTarget
      set({ dragState: null, dragTarget: null })

      const session = get().sessions[wsIdx]
      const tab = session ? findTabForPane(session, paneId) : undefined
      if (!tab) return
      layoutApi.drop(tab.id, { pane_id: paneId, column_id: columnId, row: rowIdx, zone })
        .then(applyLayoutSnapshot)
        .catch(err => {
          console.error('[layout] drop failed:', err)
          refreshTabLayout(tab.id)
        })
    },

    // ── Pane reorder ────────────────────────────────────────────────────────

    movePaneUp: (wsIdx, paneId) => dispatchMove(wsIdx, paneId, 'up'),
    movePaneDown: (wsIdx, paneId) => dispatchMove(wsIdx, paneId, 'down'),
    movePaneLeft: (wsIdx, paneId) => dispatchMove(wsIdx, paneId, 'left'),
    movePaneRight: (wsIdx, paneId) => dispatchMove(wsIdx, paneId, 'right'),

    // ── Drag reorder ────────────────────────────────────────────────────────

    reorderSessions: (fromIndex, toIndex) =>
      set(s => {
        const sessions = [...s.sessions]
        const [moved] = sessions.splice(fromIndex, 1)
        sessions.splice(toIndex, 0, moved)
        const focusedWs = s.focusedWs === fromIndex
          ? toIndex
          : s.focusedWs > fromIndex && s.focusedWs <= toIndex
            ? s.focusedWs - 1
            : s.focusedWs < fromIndex && s.focusedWs >= toIndex
              ? s.focusedWs + 1
              : s.focusedWs
        return { sessions, focusedWs }
      }),

    reorderInColumn: (wsIdx, columnId, fromRow, toRow) => {
      const session = get().sessions[wsIdx]
      const tab = session ? getActiveTab(session) : undefined
      if (!tab) return
      const colPanes = getColumnPanes(tab.panes, columnId)
      const moved = colPanes[fromRow]
      if (!moved) return
      const zone = toRow < fromRow ? 'top' : 'bottom'
      layoutApi.drop(tab.id, { pane_id: moved.id, column_id: columnId, row: toRow, zone })
        .then(applyLayoutSnapshot)
        .catch(err => {
          console.error('[layout] reorder failed:', err)
          refreshTabLayout(tab.id)
        })
    },

    // ── Overview ────────────────────────────────────────────────────────────

    toggleOverview: () =>
      set(s => {
        if (s.overviewOpen) return { overviewOpen: false, overviewSelection: null }
        if (s.sessions.length === 0) return s
        const session = s.sessions[s.focusedWs]!
        const tab = getActiveTab(session)
        const focusedPane = tab?.panes.find(p => p.id === s.focusedPaneId)
        const columnId = focusedPane?.columnId ?? tab?.columns[0]?.id ?? 0
        const rowIdx = focusedPane?.rowIndex ?? 0
        return { overviewOpen: true, overviewSelection: { wsIdx: s.focusedWs, columnId, rowIdx } }
      }),

    openOverview: () =>
      set(s => {
        if (s.overviewOpen || s.sessions.length === 0) return s
        const session = s.sessions[s.focusedWs]!
        const tab = getActiveTab(session)
        const focusedPane = tab?.panes.find(p => p.id === s.focusedPaneId)
        const columnId = focusedPane?.columnId ?? tab?.columns[0]?.id ?? 0
        const rowIdx = focusedPane?.rowIndex ?? 0
        return { overviewOpen: true, overviewSelection: { wsIdx: s.focusedWs, columnId, rowIdx } }
      }),

    closeOverview: (commit = true) => {
      const { overviewOpen, overviewSelection } = get()
      if (!overviewOpen) return
      if (commit && overviewSelection) {
        const { wsIdx, columnId, rowIdx } = overviewSelection
        const session = get().sessions[wsIdx]
        const tab = session ? getActiveTab(session) : undefined
        const pane = tab?.panes.find(p => p.columnId === columnId && p.rowIndex === rowIdx)
        if (!pane) {
          set({ overviewOpen: false, overviewSelection: null })
          return
        }
        set(s => ({
          focusedWs: wsIdx,
          focusedPaneId: pane.id,
          columnRows: pane.columnId
            ? { ...s.columnRows, [pane.columnId]: pane.rowIndex }
            : s.columnRows,
          overviewOpen: false,
          overviewSelection: null,
        }))
      } else {
        set({ overviewOpen: false, overviewSelection: null })
      }
    },

    setOverviewSelection: (sel) => set({ overviewSelection: sel }),

    moveOverviewSelection: (axis, dir) =>
      set(s => {
        if (!s.overviewSelection) return s
        const sel = { ...s.overviewSelection }
        const session = s.sessions[sel.wsIdx]
        if (!session) return s
        const tab = getActiveTab(session)
        if (!tab) return s

        if (axis === 'ws') {
          const next = sel.wsIdx + dir
          if (next < 0 || next >= s.sessions.length) return s
          const newWs = s.sessions[next]!
          const newTab = getActiveTab(newWs)
          sel.wsIdx = next
          sel.columnId = newTab?.columns[0]?.id ?? 0
          sel.rowIdx = 0
        } else if (axis === 'column') {
          const ci = tab.columns.findIndex(c => c.id === sel.columnId)
          const nextCi = ci + dir
          if (nextCi < 0 || nextCi >= tab.columns.length) return s
          sel.columnId = tab.columns[nextCi]!.id
          // Keep the same row across columns (clamped to the target column's
          // height) instead of always starting at the first pane.
          const targetColPanes = getColumnPanes(tab.panes, sel.columnId)
          sel.rowIdx = targetColPanes.length > 0
            ? Math.min(sel.rowIdx, targetColPanes.length - 1)
            : 0
        } else {
          const colPanes = getColumnPanes(tab.panes, sel.columnId)
          const next = sel.rowIdx + dir
          if (next < 0 || next >= colPanes.length) return s
          sel.rowIdx = next
        }
        return { overviewSelection: sel }
      }),

    selectPrevSession: () => {
      const { focusedWs, sessions } = get()
      if (focusedWs <= 0) return
      const session = sessions[focusedWs - 1]!
      set({ focusedWs: focusedWs - 1, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },

    selectNextSession: () => {
      const { focusedWs, sessions } = get()
      if (focusedWs >= sessions.length - 1) return
      const session = sessions[focusedWs + 1]!
      set({ focusedWs: focusedWs + 1, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },

    selectSessionByIndex: (idx) => {
      const { sessions } = get()
      if (idx < 0 || idx >= sessions.length) return
      const session = sessions[idx]!
      set({ focusedWs: idx, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },
  }
))
