import { create } from 'zustand'
import { useSettingsStore } from './settings-store'

// ─── Re-export types & helpers for backward compatibility ─────────────────────
export type { PaneKind, Column, Pane, Tab, Session, DropZone, PaneDragTarget, DragState, PaneResizeDrag, ColumnResizeDrag } from './layout-types'
export type { OverviewSelection } from './layout-types'
export { getActiveTab, getActiveColumns, getActivePanes, getActiveLayoutType, isTilingLayout, paneAtSameRow } from './layout-helpers'

/**
 * Focus the pane one step before/after the focused pane in the active session
 * (no wrap-around at the ends). This is what Cmd+scroll cycles through and
 * what the tab bar's `<`/`>` navigation buttons trigger.
 */
export function cycleFocusedPane(direction: 1 | -1): boolean {
  const s = useLayoutStore.getState()
  const w = s.sessions[s.focusedWs]
  if (!w) return false
  const ids = getActivePanes(w).filter(p => !isMinimized(p)).map(p => p.id)
  if (!ids.length) return false
  const cur = ids.indexOf(s.focusedPaneId ?? -1)
  // Focus can be unset, or point at a pane that is no longer in this tab;
  // enter from the end the gesture moves away from instead of doing nothing.
  const next = cur === -1 ? (direction > 0 ? 0 : ids.length - 1) : cur + direction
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
import type { LayoutFocusUpdate, LayoutSnapshot } from '@/lib/api'
import { sameColumn, viewFromSnapshot } from '@/lib/layout-document'
import { isMinimized } from '@/types/tiling'
import { useTilingPreviewStore } from './tiling-preview-store'

// ─── Focus synchronization ───────────────────────────────────────────────────
//
// A local focus change is authoritative immediately. Server persistence is a
// latest-wins loop: at most one focus request is in flight per tab and newer
// local navigation replaces the pending target instead of queuing every key.
// Focus broadcasts carry revisions and this client's id so delayed echoes of
// superseded intent cannot move focus backwards.

const FOCUS_CLIENT_ID = globalThis.crypto?.randomUUID?.()
  ?? `web-${Date.now()}-${Math.random().toString(36).slice(2)}`

interface FocusSyncEntry {
  desiredPaneId: number | null
  running: boolean
  ackRevision: number
}

const focusSync = new Map<number, FocusSyncEntry>()

function focusSyncEntry(tabId: number): FocusSyncEntry {
  let entry = focusSync.get(tabId)
  if (!entry) {
    entry = { desiredPaneId: null, running: false, ackRevision: -1 }
    focusSync.set(tabId, entry)
  }
  return entry
}

function locateTab(tabId: number): { wsIdx: number; tab: Tab } | null {
  const s = useLayoutStore.getState()
  for (let wsIdx = 0; wsIdx < s.sessions.length; wsIdx++) {
    const tab = s.sessions[wsIdx]?.tabs.find(t => t.id === tabId)
    if (tab) return { wsIdx, tab }
  }
  return null
}

function tabRevision(tabId: number): number | null {
  return locateTab(tabId)?.tab.revision ?? null
}

/** Active-tab focus lives in `focusedPaneId`; inactive tabs keep their last
 * focused pane on the tab object so tab/session switches restore it. */
function effectiveTabFocus(tabId: number): number | null {
  const s = useLayoutStore.getState()
  const active = s.sessions[s.focusedWs]
  const activeTab = active ? getActiveTab(active) : undefined
  if (activeTab?.id === tabId) return s.focusedPaneId
  return locateTab(tabId)?.tab.focusedPaneId ?? null
}

/** Persist the current pane on the active tab before switching sessions. */
function rememberFocusInSessions(
  sessions: Session[],
  wsIdx: number,
  paneId: number | null,
): Session[] {
  if (paneId == null) return sessions
  const session = sessions[wsIdx]
  const tab = session ? getActiveTab(session) : undefined
  if (!session || !tab || tab.focusedPaneId === paneId) return sessions
  return sessions.map((w, i) =>
    i === wsIdx
      ? { ...w, tabs: w.tabs.map(t => (t.id === tab.id ? { ...t, focusedPaneId: paneId } : t)) }
      : w,
  )
}

function bumpTabRevision(tabId: number, revision: number) {
  useLayoutStore.setState(s => {
    let wsIdx = -1
    let prevTab: Tab | undefined
    for (let i = 0; i < s.sessions.length && !prevTab; i++) {
      const tab = s.sessions[i]?.tabs.find(t => t.id === tabId)
      if (tab) {
        wsIdx = i
        prevTab = tab
      }
    }
    if (!prevTab || (prevTab.revision ?? -1) >= revision) return s
    const active = s.sessions[s.focusedWs]
    const activeTab = active ? getActiveTab(active) : undefined
    const focus = activeTab?.id === tabId ? s.focusedPaneId : prevTab.focusedPaneId
    const nextTab = { ...prevTab, revision, focusedPaneId: focus }
    return {
      sessions: s.sessions.map((session, i) =>
        i === wsIdx
          ? { ...session, tabs: session.tabs.map(t => (t.id === tabId ? nextTab : t)) }
          : session,
      ),
    }
  })
}

/** The local tab should stay on its latest intent until the server revision
 * advances past the local acknowledgement. */
function focusForSnapshot(tabId: number, serverPaneId: number | null, revision: number): number | null {
  const entry = focusSync.get(tabId)
  if (!entry || entry.desiredPaneId == null) return serverPaneId
  if (entry.running || revision <= entry.ackRevision) return entry.desiredPaneId
  entry.desiredPaneId = serverPaneId
  entry.ackRevision = revision
  return serverPaneId
}

function needsTabbedActivation(tabId: number, paneId: number): boolean {
  const tab = locateTab(tabId)?.tab
  const pane = tab?.panes.find(p => p.id === paneId)
  const column = pane ? tab?.columns.find(c => c.id === pane.columnId) : undefined
  return column?.display === 'tabbed' && column.activePaneId !== paneId
}

function applyFocusAck(tabId: number, paneId: number, revision: number, entry: FocusSyncEntry) {
  const state = useLayoutStore.getState()
  const active = state.sessions[state.focusedWs]
  const activeTab = active ? getActiveTab(active) : undefined
  if (activeTab?.id === tabId && entry.desiredPaneId === paneId && state.focusedPaneId !== paneId) {
    state.focusPaneById(paneId, false)
  }
  bumpTabRevision(tabId, revision)
}

async function runFocusLoop(tabId: number, entry: FocusSyncEntry) {
  let failed = false
  try {
    while (entry.desiredPaneId != null) {
      const paneId = entry.desiredPaneId
      let ack: LayoutFocusUpdate
      try {
        ack = await layoutApi.focus(tabId, paneId, FOCUS_CLIENT_ID)
      } catch (err) {
        console.error('[layout] focus sync failed:', err)
        failed = true
        break
      }
      entry.ackRevision = Math.max(entry.ackRevision, ack.revision)
      if (entry.desiredPaneId !== paneId) continue
      const revision = tabRevision(tabId)
      if (revision == null || revision <= ack.revision) {
        applyFocusAck(tabId, paneId, ack.revision, entry)
      } else {
        // A remote focus was accepted while this request was in flight and
        // the server ordered it after our write. Let that newer state win.
        entry.desiredPaneId = effectiveTabFocus(tabId)
        entry.ackRevision = revision
        break
      }
      if (entry.desiredPaneId !== paneId) continue

      if (needsTabbedActivation(tabId, paneId)) {
        try {
          const snapshot = await layoutApi.command(tabId, 'set_active_pane', { pane_id: paneId })
          entry.ackRevision = Math.max(entry.ackRevision, snapshot.revision)
          applyLayoutSnapshot(snapshot)
        } catch (err) {
          console.error('[layout] activating focused pane failed:', err)
          // The local focus stays optimistic; structural state can catch up.
        }
      }
      if (entry.desiredPaneId !== paneId) continue
      const latestRevision = tabRevision(tabId)
      if (latestRevision != null && latestRevision > entry.ackRevision) {
        entry.desiredPaneId = effectiveTabFocus(tabId)
        entry.ackRevision = latestRevision
      }
      break
    }
  } finally {
    entry.running = false
    if (failed) {
      entry.desiredPaneId = null
      refreshTabLayout(tabId)
    }
  }
}

function queueServerFocus(tabId: number, paneId: number) {
  const entry = focusSyncEntry(tabId)
  entry.desiredPaneId = paneId
  if (entry.running) return
  entry.running = true
  void runFocusLoop(tabId, entry)
}

/** Apply an authoritative focus broadcast. Returns true when the local store
 * accepted it. Own-client echoes are ignored unless they confirm the latest
 * local intent, and revisions at or below the tab's revision are stale. */
export function applyServerFocus(
  tabId: number,
  paneId: number,
  revision: number,
  clientId?: string | null,
): boolean {
  if (typeof tabId !== 'number' || typeof paneId !== 'number' || typeof revision !== 'number') return false
  const located = locateTab(tabId)
  if (!located || !located.tab.panes.some(p => p.id === paneId)) return false
  const entry = focusSync.get(tabId)
  if (clientId && clientId === FOCUS_CLIENT_ID) {
    if (!entry || entry.desiredPaneId !== paneId || entry.running) return false
  }
  if ((located.tab.revision ?? -1) >= revision) return false
  if (entry && !entry.running) {
    if (revision <= entry.ackRevision) return false
    entry.desiredPaneId = paneId
    entry.ackRevision = revision
  }
  useLayoutStore.getState().focusPaneById(paneId, false)
  bumpTabRevision(tabId, revision)
  return true
}

// ─── Snapshot application ────────────────────────────────────────────────────
//
// The layout is server-authoritative. Every mutation returns a fresh
// `LayoutSnapshot`; applying it locally gives zero-latency convergence
// without a refetch, and `layout_changed` events from other clients apply
// the same path.
//
// A mutation reaches the store twice — once from the HTTP response and once
// from the server's own `layout_changed` broadcast — so applying has to be
// idempotent and cheap: objects that did not change keep their identity
// (memoized pane bodies stay untouched) and a snapshot that changes nothing
// leaves the state alone.

/** Field-by-field equality for a mapped pane. `extra` is compared by value
 *  because every snapshot carries a freshly parsed object. */
function samePane(a: Pane, b: Pane): boolean {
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

/** Same length and every element the very same object. */
function sameItems<T>(a: T[], b: T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i])
}

/** Map a server layout snapshot onto the store's session tree. */
export function applyLayoutSnapshot(snap: LayoutSnapshot) {
  const { columns, panes } = viewFromSnapshot(snap)

  useLayoutStore.setState(s => {
    // Locate the tab first: nothing to do when it is not in the tree yet.
    let wsIdx = -1
    let prevTab: Tab | undefined
    for (let i = 0; i < s.sessions.length; i++) {
      const found = s.sessions[i]!.tabs.find(t => t.id === snap.tab_id)
      if (found) {
        wsIdx = i
        prevTab = found
        break
      }
    }
    if (!prevTab) return s

    // A mutation reaches us twice — its HTTP response and the server's own
    // `layout_changed` broadcast — and two clients can interleave, so arrival
    // order is not revision order. Drop anything older than what this tab
    // already applied rather than letting a stale snapshot win.
    const revision = typeof snap.revision === 'number' ? snap.revision : null
    if (revision != null && prevTab.revision != null && revision < prevTab.revision) return s
    const nextRevision = revision ?? prevTab.revision

    // Reuse the previous objects for columns/panes that did not change, so
    // memoized consumers (pane bodies, tile rects) keep their identity.
    const prevColumns = new Map(prevTab.columns.map(c => [c.id, c]))
    const nextColumns = columns.map(c => {
      const prev = prevColumns.get(c.id)
      return prev && sameColumn(prev, c) ? prev : c
    })
    const prevPanes = new Map(prevTab.panes.map(p => [p.id, p]))
    const nextPanes = panes.map(p => {
      const prev = prevPanes.get(p.id)
      return prev && samePane(prev, p) ? prev : p
    })

    // Focus belongs to the tab; ignore ids for panes that no longer exist.
    // When the snapshot carries no valid focus (empty tab, moved/minimized
    // pane), fall back to a remembered pane only if it still exists, then to
    // the first visible pane.
    const isVisible = (id: number) => nextPanes.some(p => p.id === id && !isMinimized(p))
    const serverTabFocus = snap.focused_pane_id != null && isVisible(snap.focused_pane_id)
      ? snap.focused_pane_id
      : prevTab.focusedPaneId != null && isVisible(prevTab.focusedPaneId)
        ? prevTab.focusedPaneId
        : nextPanes.find(p => !isMinimized(p))?.id ?? null
    const preferredFocus = focusForSnapshot(snap.tab_id, serverTabFocus, nextRevision)
    const tabFocusedPaneId = preferredFocus != null && isVisible(preferredFocus)
      ? preferredFocus
      : serverTabFocus

    const tabUnchanged =
      sameItems(nextColumns, prevTab.columns) &&
      sameItems(nextPanes, prevTab.panes) &&
      prevTab.focusedPaneId === tabFocusedPaneId &&
      prevTab.revision === nextRevision &&
      prevTab.layoutType === snap.layout_type &&
      JSON.stringify(prevTab.document ?? null) === JSON.stringify(snap.document ?? null)
    const nextTab = tabUnchanged
      ? prevTab
      : {
          ...prevTab,
          columns: nextColumns,
          panes: nextPanes,
          focusedPaneId: tabFocusedPaneId,
          revision: nextRevision,
          layoutType: snap.layout_type,
          document: snap.document,
        }

    // Follow server focus only when it points at the focused session's active
    // tab (session focus may reference another tab).
    const focusedSession = s.sessions[s.focusedWs]
    const activeTabPrev = focusedSession ? getActiveTab(focusedSession) : undefined
    const activeTab = activeTabPrev?.id === snap.tab_id ? nextTab : activeTabPrev
    let focusedPaneId = s.focusedPaneId
    let columnRows = s.columnRows
    if (activeTab && activeTab.id === snap.tab_id) {
      const snapFocus = tabFocusedPaneId
      // A minimized pane is out of the layout: focus never lands on one, and
      // focus that was on it moves to the first pane still shown.
      const shown = nextPanes.filter(p => !isMinimized(p))
      if (snapFocus != null && shown.some(p => p.id === snapFocus)) {
        focusedPaneId = snapFocus
      } else if (focusedPaneId != null && !shown.some(p => p.id === focusedPaneId)) {
        // The focused pane was removed or minimized — the server is the
        // authority on focus, pick the first remaining pane as fallback.
        focusedPaneId = shown[0]?.id ?? null
      }
      // Server-driven focus also updates the per-column row memory.
      const focusedPane = activeTab.panes.find(p => p.id === focusedPaneId)
      if (focusedPane?.columnId && columnRows[focusedPane.columnId] !== focusedPane.rowIndex) {
        columnRows = { ...columnRows, [focusedPane.columnId]: focusedPane.rowIndex }
      }
    }

    if (tabUnchanged && focusedPaneId === s.focusedPaneId && columnRows === s.columnRows) return s

    // Only the session that owns the tab is rebuilt; the others keep identity.
    const sessions = tabUnchanged
      ? s.sessions
      : s.sessions.map((w, wi) =>
          wi !== wsIdx
            ? w
            : { ...w, tabs: w.tabs.map(t => (t.id === snap.tab_id ? nextTab : t)) },
        )
    return { sessions, focusedPaneId, columnRows }
  })
}

/** The pane a tab should focus: its remembered pane, else its first pane. */
function focusedPaneFor(tab: Tab | undefined): number | null {
  if (!tab) return null
  // A minimized pane is out of the layout, so it is never the pane to focus.
  const shown = tab.panes.filter(p => !isMinimized(p))
  const remembered = tab.focusedPaneId
  if (remembered != null && shown.some(p => p.id === remembered)) return remembered
  return shown[0]?.id ?? null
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

  // ── Pane state (minimize / floating)
  setPaneState: (paneId: number, patch: { minimized?: boolean; floating?: boolean; rect?: { x: number; y: number; w: number; h: number } }) => Promise<void>
  raisePane: (paneId: number) => void

  // ── Resize actions
  setPaneResizeDrag: (drag: PaneResizeDrag | null) => void
  setColumnResizeDrag: (drag: ColumnResizeDrag | null) => void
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
      const s = get()
      const session = s.sessions[wsIdx]
      if (!session || wsIdx === s.focusedWs) return
      // Leaving a session remembers the active tab's pane on the tab object.
      const sessions = rememberFocusInSessions(s.sessions, s.focusedWs, s.focusedPaneId)
      const target = sessions[wsIdx]!
      set({ sessions, focusedWs: wsIdx, focusedPaneId: focusedPaneFor(getActiveTab(target)) })
    },

    focusSessionById: (sessionId) => {
      const s = get()
      const wsIdx = s.sessions.findIndex(w => w.id === sessionId)
      // Not synced yet (a brand-new session): the provider applies it once
      // the tree loads it.
      if (wsIdx === -1) {
        set({ pendingFocusSessionId: sessionId })
        return
      }
      if (wsIdx === s.focusedWs) {
        set({ pendingFocusSessionId: null })
        return
      }
      const sessions = rememberFocusInSessions(s.sessions, s.focusedWs, s.focusedPaneId)
      set({
        sessions,
        focusedWs: wsIdx,
        focusedPaneId: focusedPaneFor(getActiveTab(sessions[wsIdx]!)),
        pendingFocusSessionId: null,
      })
    },

    selectTab: (tabId) => {
      const s = get()
      const session = s.sessions[s.focusedWs]
      const tab = session?.tabs.find(t => t.id === tabId)
      if (!session || !tab) return

      const previousTab = getActiveTab(session)
      if (previousTab?.id === tabId) return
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
            if (!pane) continue
            changed = true
            const columnRows = pane.columnId
              ? { ...s.columnRows, [pane.columnId]: pane.rowIndex }
              : s.columnRows
            const activeSession = s.sessions[s.focusedWs]
            const activeTab = activeSession ? getActiveTab(activeSession) : undefined
            // Keyboard navigation inside the active tab only changes focus;
            // keeping session/tab identities stable lets memoized tiling
            // subtrees and pane bodies skip the render entirely.
            if (wi === s.focusedWs && activeTab?.id === tab.id) {
              return { focusedPaneId: paneId, columnRows }
            }
            // Switching tab or session is rare: remember the outgoing focus
            // and point the target tab at the newly focused pane.
            const previousPaneId = s.focusedPaneId
            return {
              focusedWs: wi,
              focusedPaneId: paneId,
              columnRows,
              sessions: s.sessions.map((ww, wii) => {
                if (wii === wi) {
                  return {
                    ...ww,
                    focusedTabId: tab.id,
                    tabs: ww.tabs.map(t => {
                      if (t.id === tab.id) return { ...t, focusedPaneId: paneId }
                      if (wii === s.focusedWs && activeTab?.id === t.id && previousPaneId != null) {
                        return { ...t, focusedPaneId: previousPaneId }
                      }
                      return t
                    }),
                  }
                }
                if (wii === s.focusedWs && activeTab && previousPaneId != null) {
                  return {
                    ...ww,
                    tabs: ww.tabs.map(t =>
                      t.id === activeTab.id ? { ...t, focusedPaneId: previousPaneId } : t
                    ),
                  }
                }
                return ww
              }),
            }
          }
        }
        return s
      })
      // A focused floating window comes to the front, including keyboard and
      // sidebar focus changes. Clicking an already-focused window still raises
      // it from the tile itself. Remote focus updates leave stacking alone.
      const located = findPaneTab(paneId)
      if (syncServer && located?.tab.panes.find(p => p.id === paneId)?.layoutState?.float) {
        get().raisePane(paneId)
      }
      // Mirror focus to the server so remote clients follow. The per-tab
      // loop coalesces bursts and activates a tabbed column once the latest
      // focus target is known.
      if (!changed || !syncServer) return
      if (located) queueServerFocus(located.tab.id, paneId)
    },

    focusNewPane: (_sessionId, _columnId, _rowIndex, paneId) => {
      // Route through the regular focus path so the pane's tab/session and
      // per-column row memory stay in sync with the new focus.
      get().focusPaneById(paneId, false)
      // Pane not in the tree yet (session still syncing): remember it so the
      // sync applies it once the pane arrives.
      if (get().focusedPaneId !== paneId) set({ focusedPaneId: paneId })
      // The new pane is the latest focus intent on its tab. This supersedes an
      // in-flight focus sync for the pane that owned the button (pointerdown
      // focuses the old pane before the click creates the new one), so that
      // ack can no longer pull focus back to the old pane.
      const located = findPaneTab(paneId)
      if (located) queueServerFocus(located.tab.id, paneId)
    },

    // ── Pane state ─────────────────────────────────────────────────────────

    setPaneState: (paneId, patch) => {
      const located = findPaneTab(paneId)
      if (!located) return Promise.resolve()
      // Resolves once the new snapshot is applied, so a caller can act on the
      // pane's new state — restoring a minimized pane focuses it.
      return layoutApi.setPaneState(located.tab.id, paneId, patch)
        .then(applyLayoutSnapshot)
        .catch(err => {
          console.error('[layout] pane state failed:', err)
          refreshTabLayout(located.tab.id)
        })
    },

    raisePane: (paneId) => {
      const located = findPaneTab(paneId)
      if (!located) return
      const pane = located.tab.panes.find(p => p.id === paneId)
      const rect = pane?.layoutState?.float
      if (!rect) return
      const maxZ = located.tab.panes.reduce((max, p) => Math.max(max, p.layoutState?.float?.z ?? 0), 0)
      if (rect.z >= maxZ) return
      const nextZ = maxZ + 1
      set(s => ({
        sessions: s.sessions.map((session, wi) => {
          if (wi !== located.wsIdx) return session
          return {
            ...session,
            tabs: session.tabs.map(tab => {
              if (tab.id !== located.tab.id) return tab
              return {
                ...tab,
                panes: tab.panes.map(p =>
                  p.id === paneId && p.layoutState?.float
                    ? { ...p, layoutState: { ...p.layoutState, float: { ...p.layoutState.float, z: nextZ } } }
                    : p,
                ),
              }
            }),
          }
        }),
      }))
      layoutApi.raisePane(located.tab.id, paneId).then(applyLayoutSnapshot).catch(() => {})
    },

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

    /**
     * Commit a finished resize. The live geometry only ever lived in the
     * preview store, so the values sent here are read from it; the layout store
     * itself is not touched until the server snapshot lands.
     */
    commitResize: () => {
      const { paneResizeDrag, columnResizeDrag } = get()
      const preview = useTilingPreviewStore.getState()
      const s = get()

      if (paneResizeDrag) {
        const { wsIdx, paneId } = paneResizeDrag
        const session = s.sessions[wsIdx]
        const tab = session ? getActiveTab(session) : undefined
        const pane = tab?.panes.find(p => p.id === paneId)
        if (tab && pane) {
          const height = preview.paneHeights?.paneId === pane.id ? preview.paneHeights.height : pane.height
          layoutApi.resizePane(tab.id, paneId, height)
            .then(snap => {
              applyLayoutSnapshot(snap)
              useTilingPreviewStore.getState().settlePaneHeights(paneId)
            })
            .catch(err => {
              console.error('[layout] resize pane failed:', err)
              refreshTabLayout(tab.id)
              useTilingPreviewStore.getState().settlePaneHeights(paneId)
            })
        }
      } else if (columnResizeDrag) {
        const { wsIdx, columnId } = columnResizeDrag
        const session = s.sessions[wsIdx]
        const tab = session ? getActiveTab(session) : undefined
        const col = tab?.columns.find(c => c.id === columnId)
        if (tab && col) {
          const width = preview.columnWidth?.columnId === col.id ? preview.columnWidth.width : col.width
          layoutApi.resizeColumn(tab.id, columnId, width)
            .then(snap => {
              applyLayoutSnapshot(snap)
              useTilingPreviewStore.getState().settleColumnWidth(columnId)
            })
            .catch(err => {
              console.error('[layout] resize column failed:', err)
              refreshTabLayout(tab.id)
              useTilingPreviewStore.getState().settleColumnWidth(columnId)
            })
        }
      }

      set({ resizingPaneIds: new Set(), paneResizeDrag: null, columnResizeDrag: null })
    },

    setColumnWidth: (wsIdx, columnId, newWidth) => {
      // Authoritative local update (keyboard resize / width presets): the store
      // holds the new width straight away, the server catches up below.
      set(s => {
        const w = s.sessions[wsIdx]
        if (!w) return s
        const tab = getActiveTab(w)
        if (!tab) return s
        const ci = tab.columns.findIndex(c => c.id === columnId)
        if (ci === -1) return s
        const col = tab.columns[ci]!
        const bothPinned = tab.columns.some(c => c.pin === 'left') && tab.columns.some(c => c.pin === 'right')
        const maxWidth = col.pin ? (bothPinned ? 1 / 3 : 0.5) : 1
        const width = Math.max(useSettingsStore.getState().minPaneWidth, Math.min(maxWidth, newWidth))
        if (col.width === width) return s
        const columns = [...tab.columns]
        columns[ci] = { ...col, width }
        const newTab = { ...tab, columns }
        return {
          sessions: s.sessions.map((ws, wi) =>
            wi !== wsIdx ? ws : { ...ws, tabs: ws.tabs.map(t => (t.id === tab.id ? newTab : t)) },
          ),
        }
      })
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
    /** Pointer moves arrive far more often than the target changes; keep the
     *  previous object when nothing moved so the tree does not re-render. */
    setDragTarget: (target) =>
      set(s => {
        const cur = s.dragTarget
        if (cur === target) return s
        if (
          cur && target &&
          cur.wsIdx === target.wsIdx &&
          cur.columnId === target.columnId &&
          cur.rowIdx === target.rowIdx &&
          cur.zone === target.zone
        ) return s
        return { dragTarget: target }
      }),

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
        set({ overviewOpen: false, overviewSelection: null })
        if (!pane) return
        // Go through the focus action so the server sync, session/tab
        // memory and column row memory all follow the overview choice.
        get().focusPaneById(pane.id)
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
      const { focusedWs, sessions, focusedPaneId } = get()
      if (focusedWs <= 0) return
      const next = rememberFocusInSessions(sessions, focusedWs, focusedPaneId)
      const session = next[focusedWs - 1]!
      set({ sessions: next, focusedWs: focusedWs - 1, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },

    selectNextSession: () => {
      const { focusedWs, sessions, focusedPaneId } = get()
      if (focusedWs >= sessions.length - 1) return
      const next = rememberFocusInSessions(sessions, focusedWs, focusedPaneId)
      const session = next[focusedWs + 1]!
      set({ sessions: next, focusedWs: focusedWs + 1, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },

    selectSessionByIndex: (idx) => {
      const { focusedWs, sessions, focusedPaneId } = get()
      if (idx < 0 || idx >= sessions.length || idx === focusedWs) return
      const next = rememberFocusInSessions(sessions, focusedWs, focusedPaneId)
      const session = next[idx]!
      set({ sessions: next, focusedWs: idx, focusedPaneId: focusedPaneFor(getActiveTab(session)) })
    },
  }
))
