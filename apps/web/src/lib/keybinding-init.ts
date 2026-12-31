import { KeybindingRegistry, KeybindingEngine, parseSpec, type Binding, type KeyChord, type KeySeq } from '@zem-sh/keybinding'
import { paneRegistry } from '@zem-sh/pane'
import type { PaneBinding } from '@zem-sh/pane'
import { useLayoutStore, applyLayoutSnapshot, getActivePanes, getActiveColumns } from '@/store/layout-store'
import { columnMaxWidth, paneToFocusInColumn, visualColumnOrder } from '@/types/tiling'
import { getActiveTab, getActiveLayoutType } from '@/store/layout-helpers'
import { deletePane, deletePanes, deleteSession, createSession, createTab, deleteTab, movePaneToTab, runLayoutOp } from '@/lib/queries'
import { layoutApi } from '@/lib/api'
import { useSettingsStore } from '@/store/settings-store'
import { useCommandPaletteStore } from '@/store/command-palette-store'
import { useConnectionStore } from '@/store/connection-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useLeaderStore } from '@/store/leader-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import { toggleFlash } from '@/lib/flash'
import { ZOOM_STEP, setZoom, zoomBy } from '@/lib/zoom'
import { revealFocusedColumn, rememberCenteredColumn, centerVisibleColumns } from '@/lib/tiling-scroll'

// ─── Engine singleton ──────────────────────────────────────────────────────────

let engine: KeybindingEngine | null = null

declare global {
  // Global bridge mirroring `window.__zemPaneRegistry`: pane packages are built
  // standalone (no @zem-sh/keybinding dependency), so they reach the engine through
  // this window reference instead of an import. Set lazily with the engine.
  interface Window {
    __zemKeybindingEngine?: KeybindingEngine
  }
}

/**
 * The leader chord, shared by the engine and by `parseSpec` so a persisted
 * "<leader> s" override expands to the same sequence the engine buffers.
 * This is a mutable reference that gets updated when the leader changes.
 */
export let LEADER: KeyChord[] = [{ key: 'a', ctrl: true }]

export function updateLeader(chords: KeyChord[]) {
  LEADER = chords
  const engine = getKeybindingEngine()
  engine.setLeader({ keys: chords })
}

export function getKeybindingEngine() {
  if (!engine) {
    const registry = new KeybindingRegistry()
    // Read leader from store if available
    const storedLeader = useLeaderStore.getState().leaderKey
    const initialLeader = storedLeader.length > 0 ? storedLeader : LEADER
    engine = new KeybindingEngine(registry, {
      leader: { keys: initialLeader },
      sequenceTimeoutMs: useSettingsStore.getState().sequenceTimeoutMs,
    })
    // Update LEADER to match stored value
    if (storedLeader.length > 0) {
      LEADER = storedLeader
    }
    window.__zemKeybindingEngine = engine
  }
  return engine
}

// Mutating bindings require an editable connection. The old dispatcher checked
// `canEdit` once for the whole listener; as a `when` predicate it is evaluated
// per-dispatch, so bindings go live the moment a viewer is granted edit rights.
const canEdit = () => useConnectionStore.getState().canEdit

// While the overview is open it owns the keyboard: the previous dispatcher
// returned early for every global shortcut except ⌘O (toggle overview itself).
const overviewClosed = () => !useLayoutStore.getState().overviewOpen

const tilingActive = () => {
  const s = useLayoutStore.getState()
  const session = s.sessions[s.focusedWs]
  return !session || getActiveLayoutType(session) === 'tiling'
}

// Column widths are not normalized, so resizing or full-widthing a column can
// push it beyond the tiling container's right edge. Keep the focused column in
// view by scrolling the container so its right edge is visible.
//
// When animations are on the column's width animates via CSS transition, so a
// fixed scroll target would fall out of sync with the moving column and cause a
// visible jump at the end. Instead we track the column frame-by-frame and
// scroll exactly its current overflow — the scroll follows the transition 1:1.
function scrollFocusedColumnIntoView() {
  const s = useLayoutStore.getState()
  const w = s.sessions[s.focusedWs]
  if (!w || s.focusedPaneId == null) return
  const el = document.querySelector<HTMLElement>(`[data-pane-tile-id="${s.focusedPaneId}"]`)
  if (!el || el.dataset.floatPaneId) return
  const animate = useSettingsStore.getState().layoutAnimations
  const run = () => revealFocusedColumn(el, animate)
  if (!animate) {
    requestAnimationFrame(run)
    return
  }
  const t0 = performance.now()
  const step = () => {
    run()
    if (performance.now() - t0 < 300) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function focusedColumn() {
  const s = useLayoutStore.getState()
  const w = s.sessions[s.focusedWs]
  if (!w || !s.focusedPaneId) return null
  const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
  const tab = getActiveTab(w)
  if (!pane || !tab) return null
  const col = tab.columns.find(c => c.id === pane.columnId)
  return col ? { session: w, tab, pane, col } : null
}

/**
 * Make the columns currently visible in the tiling viewport split the view
 * evenly: each visible column (any part of it intersecting the viewport, even
 * a sliver) becomes 1 / count of the viewport wide, so the visible set tiles
 * the viewport exactly. Offscreen columns are left untouched, and the grid
 * scrolls to the first visible column so the balanced set fills the view.
 */
function balanceVisibleColumns() {
  const s = useLayoutStore.getState()
  const w = s.sessions[s.focusedWs]
  const tab = w ? getActiveTab(w) : undefined
  if (!tab || (tab.layoutType ?? 'tiling') !== 'tiling') return
  const columns = tab.columns.filter(col => !col.pin)
  if (columns.length === 0) return
  const scroller = document.querySelector<HTMLElement>(
    `[data-tab-id="${tab.id}"] [data-tiling-scroll-container]`,
  )
  let targets = columns
  let firstVisibleStart = 0
  if (scroller && scroller.clientWidth > 0) {
    const width = scroller.clientWidth
    const pinLeft = Number(scroller.dataset.pinInsetLeft || 0) * width
    const pinRight = Number(scroller.dataset.pinInsetRight || 0) * width
    const viewStart = scroller.scrollLeft + pinLeft
    const viewEnd = scroller.scrollLeft + width - pinRight
    let x = pinLeft / width
    const visible = []
    for (const col of columns) {
      const colStart = x * width
      const colEnd = (x + col.width) * width
      if (colEnd > viewStart + 0.5 && colStart < viewEnd - 0.5) {
        if (visible.length === 0) firstVisibleStart = Math.max(0, x - pinLeft / width)
        visible.push(col)
      }
      x += col.width
    }
    if (visible.length > 0) targets = visible
  }
  const balanced = 1 / targets.length
  if (targets.every(col => Math.abs(col.width - balanced) < 0.001)) return
  // The server has no batch width command, so resize each visible column with
  // the existing per-column command. The server serializes them under the
  // tab's layout lock, so snapshots move monotonically toward the balanced
  // state; apply the final layout once every call has settled.
  void Promise.all(targets.map(col => layoutApi.resizeColumn(tab.id, col.id, balanced)))
    .then(() => layoutApi.get(tab.id))
    .then(snapshot => {
      applyLayoutSnapshot(snapshot)
      requestAnimationFrame(() => {
        const current = document.querySelector<HTMLElement>(
          `[data-tab-id="${tab.id}"] [data-tiling-scroll-container]`,
        )
        if (current && current.clientWidth > 0) {
          current.scrollLeft = firstVisibleStart * current.clientWidth
        }
      })
    })
    .catch(err => console.error('[layout] balance visible columns failed:', err))
}

// ─── Binding definitions ──────────────────────────────────────────────────────

function createGlobalBindings(leader: KeyChord[]): Binding[] {
  // Every global binding is now leader-prefixed. The leader chord is prepended
  // to a single plain-key chord (no Cmd/Ctrl/Alt).
  const L = (key: string, shift?: boolean, ctrl?: boolean): KeyChord[] => {
    const chord: KeyChord = { key }
    if (shift) chord.shift = true
    if (ctrl) chord.ctrl = true
    return [...leader, chord]
  }

  return [
    {
      id: 'global:toggle-overview',
      scope: 'global',
      keys: L('o'),
      description: 'Toggle overview',
      group: 'Global',
      // No `when` guard: the overview toggle must keep working while the
      // overview is open (it closes it). The overview guard applies to every
      // *other* binding.
      action: () => useLayoutStore.getState().toggleOverview(),
    },
    {
      id: 'global:new-session',
      scope: 'global',
      keys: L('n'),
      description: 'New session',
      group: 'Global',
      when: overviewClosed,
      action: () => {
        const count = useLayoutStore.getState().sessions.length
        createSession(`untitled ${count + 1}`).catch(() => {})
      },
    },
    {
      id: 'global:settings',
      scope: 'global',
      keys: L(','),
      description: 'Open settings',
      group: 'Global',
      when: overviewClosed,
      action: () => {
        useSettingsStore.getState().setSettingsOpen(true)
        useSettingsStore.getState().setSettingsTab('general')
      },
    },
    {
      id: 'global:keybindings-help',
      scope: 'global',
      keys: L('?'),
      description: 'Show keybindings',
      group: 'Global',
      when: overviewClosed,
      action: () => {
        window.dispatchEvent(new CustomEvent('toggle-keybindings-help'))
      },
    },
    {
      id: 'global:command-palette',
      scope: 'global',
      keys: L('p'),
      description: 'Toggle command palette',
      group: 'Global',
      when: overviewClosed,
      action: () => useCommandPaletteStore.getState().toggleOpen(),
    },
    {
      id: 'global:zen-mode',
      scope: 'global',
      keys: L('z'),
      description: 'Toggle zen mode',
      group: 'Global',
      when: overviewClosed,
      action: () => useZenModeStore.getState().toggleZen(),
    },
    {
      id: 'global:flash-mode',
      scope: 'global',
      keys: L('s'),
      description: 'Flash: label interactive items',
      group: 'Global',
      when: overviewClosed,
      action: () => toggleFlash(),
    },
    {
      id: 'global:zoom-out',
      scope: 'global',
      keys: L('-'),
      description: 'Zoom out',
      group: 'Global',
      when: overviewClosed,
      action: () => zoomBy(-ZOOM_STEP),
    },
    {
      id: 'global:zoom-in',
      scope: 'global',
      keys: L('='),
      description: 'Zoom in',
      group: 'Global',
      when: overviewClosed,
      action: () => zoomBy(ZOOM_STEP),
    },
    {
      id: 'global:zoom-reset',
      scope: 'global',
      keys: L('0'),
      description: 'Reset zoom to 100%',
      group: 'Global',
      when: overviewClosed,
      action: () => setZoom(1),
    },
    // Tab switching owns plain leader + number. Session switching uses the
    // Vim-style `g` namespace (`<leader> g 1` … `<leader> g 9`) so it is
    // reliable across keyboard layouts where Shift+1 becomes `!`.
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `global:jump-session-${i + 1}`,
      scope: 'global' as const,
      keys: [...leader, { key: 'g' }, { key: String(i + 1) }],
      description: `Jump to session ${i + 1}`,
      group: 'Global',
      when: overviewClosed,
      action: () => useLayoutStore.getState().selectSessionByIndex(i),
    })),
  ]
}



function createLayoutBindings(leader: KeyChord[]): Binding[] {

  // Every layout binding is leader-prefixed: the leader chord is prepended to a
  // single plain-key chord (no Cmd/Ctrl/Alt). Shift is kept where it
  // distinguishes a variant (e.g. 'c' split down vs 'C' close column).
  const L = (key: string, shift?: boolean, ctrl?: boolean): KeyChord[] => {
    const chord: KeyChord = { key }
    if (shift) chord.shift = true
    if (ctrl) chord.ctrl = true
    return [...leader, chord]
  }

  // Layout bindings live in the `app` scope: they only fire while a tiling
  // layout is mounted (see TilingLayout). When no workspace is active (welcome
  // screen), the `app` scope is inactive and these no-op.
  const bindings: Binding[] = [
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `layout:switch-tab-${i + 1}`,
      scope: 'app' as const,
      keys: L(String(i + 1)),
      description: `Switch to tab ${i + 1}`,
      group: 'Layout',
      when: () => canEdit() && overviewClosed(),
      action: () => {
        const s = useLayoutStore.getState()
        const session = s.sessions[s.focusedWs]
        const tab = session?.tabs[i]
        if (tab) s.selectTab(tab.id)
      },
    })),
    // Move the focused pane to another tab: <leader> shift+1 … shift+9. The
    // server owns the move; the client just points it at the target tab.
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `layout:move-pane-to-tab-${i + 1}`,
      scope: 'app' as const,
      keys: L(String(i + 1), true),
      description: `Move pane to tab ${i + 1}`,
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const session = s.sessions[s.focusedWs]
        const tab = session?.tabs[i]
        if (tab && s.focusedPaneId != null) {
          movePaneToTab(s.focusedPaneId, tab.id).catch(() => {})
        }
      },
    })),
    {
      id: 'layout:split-down',
      scope: 'app',
      keys: L('c'),
      description: 'Split pane down',
      group: 'Layout',
      action: () => {
        window.dispatchEvent(new CustomEvent('pane:split-down', { detail: {} }))
      },
    },
    {
      id: 'layout:close-pane',
      scope: 'app',
      keys: [...leader, { key: 'd' }, { key: 'd' }],
      description: 'Delete focused pane',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (w && s.focusedPaneId) deletePane(s.focusedPaneId).catch(() => {})
      },
    },
    {
      id: 'layout:new-tab',
      scope: 'app',
      keys: L('t'),
      description: 'New tab',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const session = s.sessions[s.focusedWs]
        if (session) createTab(session.id, 'New Tab').catch(() => {})
      },
    },
    {
      id: 'layout:close-tab',
      scope: 'app',
      keys: [...leader, { key: 'd' }, { key: 't' }],
      description: 'Delete focused tab',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const session = s.sessions[s.focusedWs]
        const tab = session ? getActiveTab(session) : undefined
        if (tab) deleteTab(tab.id).catch(() => {})
      },
    },
    {
      id: 'layout:close-session',
      scope: 'app',
      keys: [...leader, { key: 'd' }, { key: 'p' }],
      description: 'Close session',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const session = s.sessions[s.focusedWs]
        if (session) deleteSession(session.id).catch(() => {})
      },
    },
    {
      id: 'layout:close-column',
      scope: 'app',
      keys: L('c', true),
      description: 'Close column',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const session = s.sessions[s.focusedWs]
        if (!session || !s.focusedPaneId) return
        const pane = getActivePanes(session).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const colPanes = getActivePanes(session).filter(p => p.columnId === pane.columnId)
        const tabId = session.focusedTabId ?? session.tabs[0]?.id
        if (tabId) void deletePanes(tabId, colPanes.map(p => p.id))
      },
    },
    {
      id: 'layout:focus-prev-col',
      scope: 'app',
      keys: L('h'),
      description: 'Focus previous column',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const columns = visualColumnOrder(getActiveColumns(w))
        const ci = columns.findIndex(c => c.id === pane.columnId)
        if (ci > 0) {
          const prevCol = columns[ci - 1]!
          // Return to the row last focused in this column (clamped to its
          // height); fall back to the focused pane's row on first visit.
          const remembered = s.columnRows[prevCol.id]
          const row = remembered !== undefined ? remembered : pane.rowIndex
          const target = paneToFocusInColumn(getActivePanes(w), prevCol, row, s.focusedPaneId)
          if (target) s.focusPaneById(target.id)
        }
      },
    },
    {
      id: 'layout:focus-next-col',
      scope: 'app',
      keys: L('l'),
      description: 'Focus next column',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const columns = visualColumnOrder(getActiveColumns(w))
        const ci = columns.findIndex(c => c.id === pane.columnId)
        if (ci < columns.length - 1) {
          const nextCol = columns[ci + 1]!
          // Return to the row last focused in this column (clamped to its
          // height); fall back to the focused pane's row on first visit.
          const remembered = s.columnRows[nextCol.id]
          const row = remembered !== undefined ? remembered : pane.rowIndex
          const target = paneToFocusInColumn(getActivePanes(w), nextCol, row, s.focusedPaneId)
          if (target) s.focusPaneById(target.id)
        }
      },
    },
    {
      id: 'layout:focus-prev-pane',
      scope: 'app',
      keys: L('k'),
      description: 'Focus previous pane',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const colPanes = getActivePanes(w).filter(p => p.columnId === pane.columnId).sort((a, b) => a.rowIndex - b.rowIndex)
        const ri = colPanes.findIndex(p => p.id === s.focusedPaneId)
        if (ri > 0) {
          s.focusPaneById(colPanes[ri - 1]!.id)
        } else {
          const prev = s.focusedWs - 1
          if (prev >= 0) s.selectSession(prev)
        }
      },
    },
    {
      id: 'layout:focus-next-pane',
      scope: 'app',
      keys: L('j'),
      description: 'Focus next pane',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const colPanes = getActivePanes(w).filter(p => p.columnId === pane.columnId).sort((a, b) => a.rowIndex - b.rowIndex)
        const ri = colPanes.findIndex(p => p.id === s.focusedPaneId)
        if (ri < colPanes.length - 1) {
          s.focusPaneById(colPanes[ri + 1]!.id)
        } else {
          const next = s.focusedWs + 1
          if (next < s.sessions.length) s.selectSession(next)
        }
      },
    },
    {
      id: 'layout:move-pane-left',
      scope: 'app',
      keys: L('h', true),
      description: 'Move pane left',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        if (s.focusedPaneId) s.movePaneLeft(s.focusedWs, s.focusedPaneId)
      },
    },
    {
      id: 'layout:move-pane-right',
      scope: 'app',
      keys: L('l', true),
      description: 'Move pane right',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        if (s.focusedPaneId) s.movePaneRight(s.focusedWs, s.focusedPaneId)
      },
    },
    {
      id: 'layout:move-pane-up',
      scope: 'app',
      keys: L('k', true),
      description: 'Move pane up',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        if (s.focusedPaneId) s.movePaneUp(s.focusedWs, s.focusedPaneId)
      },
    },
    {
      id: 'layout:move-pane-down',
      scope: 'app',
      keys: L('j', true),
      description: 'Move pane down',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        if (s.focusedPaneId) s.movePaneDown(s.focusedWs, s.focusedPaneId)
      },
    },
    {
      id: 'layout:decrease-col-width',
      scope: 'app',
      keys: L('['),
      description: 'Decrease column width',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const col = getActiveColumns(w).find(c => c.id === pane.columnId)
        if (col) {
          s.setColumnWidth(s.focusedWs, col.id, Math.max(useSettingsStore.getState().minPaneWidth, col.width - 0.1))
          scrollFocusedColumnIntoView()
        }
      },
    },
    {
      id: 'layout:increase-col-width',
      scope: 'app',
      keys: L(']'),
      description: 'Increase column width',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const col = getActiveColumns(w).find(c => c.id === pane.columnId)
        if (col) {
          s.setColumnWidth(s.focusedWs, col.id, Math.min(1, col.width + 0.1))
          scrollFocusedColumnIntoView()
        }
      },
    },
    {
      id: 'layout:decrease-pane-height',
      scope: 'app',
      keys: L('[', true),
      description: 'Decrease pane height',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        if (s.focusedPaneId) s.adjustPaneHeight(s.focusedWs, s.focusedPaneId, -0.05)
      },
    },
    {
      id: 'layout:increase-pane-height',
      scope: 'app',
      keys: L(']', true),
      description: 'Increase pane height',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        if (s.focusedPaneId) s.adjustPaneHeight(s.focusedWs, s.focusedPaneId, 0.05)
      },
    },
    {
      id: 'layout:toggle-full-width',
      scope: 'app',
      keys: L('f'),
      description: 'Toggle full width',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused) return
        void layoutApi.command(focused.tab.id, 'maximize_column', { column_id: focused.col.id })
          .then(applyLayoutSnapshot)
          .then(() => scrollFocusedColumnIntoView())
      },
    },
    {
      id: 'layout:float-pane',
      scope: 'app',
      keys: L('f', true),
      description: 'Float or dock the focused pane',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (pane) void s.setPaneState(pane.id, { floating: !pane.layoutState?.float })
      },
    },
    {
      id: 'layout:minimize-pane',
      scope: 'app',
      keys: L('m'),
      description: 'Minimize the focused pane',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (pane) void s.setPaneState(pane.id, { minimized: !pane.layoutState?.minimized })
      },
    },
    {
      id: 'layout:equalize',
      scope: 'app',
      keys: L('q'),
      description: 'Equalize columns and panes',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        const tabId = w?.focusedTabId ?? w?.tabs[0]?.id
        if (tabId) void runLayoutOp(tabId, 'equalize')
      },
    },
    {
      id: 'layout:balance-visible-columns',
      scope: 'app',
      keys: L('w'),
      description: 'Split the view evenly across visible columns',
      group: 'Layout',
      action: () => balanceVisibleColumns(),
    },
    {
      id: 'layout:cascade',
      scope: 'app',
      keys: L('x'),
      description: 'Cascade floating windows',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        const tab = w ? getActiveTab(w) : undefined
        if (tab && (tab.layoutType ?? 'tiling') === 'floating') void runLayoutOp(tab.id, 'cascade')
      },
    },
    {
      id: 'layout:tile-windows',
      scope: 'app',
      keys: L('t', true),
      description: 'Tile floating windows',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        const tab = w ? getActiveTab(w) : undefined
        if (tab && (tab.layoutType ?? 'tiling') === 'floating') void runLayoutOp(tab.id, 'tile')
      },
    },
    {
      id: 'layout:cycle-width-presets',
      scope: 'app',
      keys: L('r'),
      description: 'Cycle width presets',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const col = getActiveColumns(w).find(c => c.id === pane.columnId)
        if (!col) return
        // Ascending, so "next larger than the current width" always walks the
        // list from narrow to wide regardless of the order it was entered in.
        const presets = [...useSettingsStore.getState().widthPresets].sort((a, b) => a - b)
        if (presets.length === 0) return
        const maxWidth = columnMaxWidth(getActiveColumns(w), col)
        const allowed = presets.filter(p => p <= maxWidth + 0.001)
        const next = (allowed.find(p => p > col.width + 0.01) ?? allowed[0] ?? presets[0]!)
        s.setColumnWidth(s.focusedWs, col.id, Math.min(maxWidth, next))
        scrollFocusedColumnIntoView()
      },
    },
    {
      id: 'layout:cycle-width-presets-prev',
      scope: 'app',
      keys: L('r', true),
      description: 'Cycle width presets backward',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused) return
        const presets = [...useSettingsStore.getState().widthPresets].sort((a, b) => a - b)
        if (presets.length === 0) return
        const maxWidth = columnMaxWidth(getActiveColumns(focused.session), focused.col)
        const allowed = presets.filter(p => p <= maxWidth + 0.001)
        const prev = [...allowed].reverse().find(p => p < focused.col.width - 0.01) ?? allowed[allowed.length - 1] ?? presets[presets.length - 1]!
        useLayoutStore.getState().setColumnWidth(useLayoutStore.getState().focusedWs, focused.col.id, Math.min(maxWidth, prev))
        scrollFocusedColumnIntoView()
      },
    },
    {
      id: 'layout:cycle-height-presets',
      scope: 'app',
      keys: L('v'),
      description: 'Cycle pane height presets',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused || focused.col.display === 'tabbed') return
        const colPanes = getActivePanes(focused.session).filter(p => p.columnId === focused.col.id)
        if (colPanes.length < 2) return
        const total = colPanes.reduce((sum, p) => sum + p.height, 0) || 1
        const share = focused.pane.height / total
        const presets = [...useSettingsStore.getState().heightPresets].sort((a, b) => a - b)
        if (presets.length === 0) return
        const next = presets.find(p => p > share + 0.01) ?? presets[0]!
        const target = Math.min(0.95, Math.max(0.05, next)) * total
        void layoutApi.resizePane(focused.tab.id, focused.pane.id, target).then(applyLayoutSnapshot)
      },
    },
    {
      id: 'layout:toggle-column-tabs',
      scope: 'app',
      keys: L('u'),
      description: 'Toggle tabbed column',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused) return
        void layoutApi.command(focused.tab.id, 'toggle_column_display', { column_id: focused.col.id })
          .then(applyLayoutSnapshot)
      },
    },
    {
      id: 'layout:pin-column-left',
      scope: 'app',
      keys: L('i'),
      description: 'Pin column to the left edge',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused) return
        const edge = focused.col.pin === 'left' ? null : 'left'
        void layoutApi.command(focused.tab.id, 'pin_column', { column_id: focused.col.id, edge })
          .then(applyLayoutSnapshot)
      },
    },
    {
      id: 'layout:pin-column-right',
      scope: 'app',
      keys: L('i', true),
      description: 'Pin column to the right edge',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused) return
        const edge = focused.col.pin === 'right' ? null : 'right'
        void layoutApi.command(focused.tab.id, 'pin_column', { column_id: focused.col.id, edge })
          .then(applyLayoutSnapshot)
      },
    },
    {
      id: 'layout:center-column',
      scope: 'app',
      keys: L('g'),
      description: 'Center the focused column',
      group: 'Layout',
      action: () => {
        const focused = focusedColumn()
        if (!focused) return
        rememberCenteredColumn(focused.col.id)
        const el = document.querySelector<HTMLElement>(`[data-pane-tile-id="${focused.pane.id}"]`)
        if (el) revealFocusedColumn(el, useSettingsStore.getState().layoutAnimations, { forceCenter: true })
      },
    },
    {
      id: 'layout:focus-first-col',
      scope: 'app',
      keys: L('h', false, true),
      description: 'Focus first column',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w) return
        const first = visualColumnOrder(getActiveColumns(w))[0]
        if (!first) return
        const pane = paneToFocusInColumn(getActivePanes(w), first, 0, s.focusedPaneId)
        if (pane) s.focusPaneById(pane.id)
      },
    },
    {
      id: 'layout:focus-last-col',
      scope: 'app',
      keys: L('l', false, true),
      description: 'Focus last column',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        if (!w) return
        const cols = visualColumnOrder(getActiveColumns(w))
        const last = cols[cols.length - 1]
        if (!last) return
        const pane = paneToFocusInColumn(getActivePanes(w), last, 0, s.focusedPaneId)
        if (pane) s.focusPaneById(pane.id)
      },
    },
    {
      id: 'layout:center-visible-columns',
      scope: 'app',
      keys: L('w', true),
      description: 'Center the columns currently in view',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.sessions[s.focusedWs]
        const tab = w ? getActiveTab(w) : undefined
        if (!tab) return
        const scroller = document.querySelector<HTMLElement>(
          `[data-tab-id="${tab.id}"] [data-tiling-scroll-container]`,
        )
        if (scroller) centerVisibleColumns(scroller, useSettingsStore.getState().layoutAnimations)
      },
    },
  ]

  // Navigation remains available to viewers; only actions that mutate the
  // layout or server state require edit access.
  const navigationBindings = new Set([
    'layout:switch-tab-1',
    'layout:switch-tab-2',
    'layout:switch-tab-3',
    'layout:switch-tab-4',
    'layout:switch-tab-5',
    'layout:switch-tab-6',
    'layout:switch-tab-7',
    'layout:switch-tab-8',
    'layout:switch-tab-9',
    'layout:focus-prev-col',
    'layout:focus-next-col',
    'layout:focus-prev-pane',
    'layout:focus-next-pane',
    'layout:focus-first-col',
    'layout:focus-last-col',
    'layout:center-column',
    'layout:center-visible-columns',
  ])

  const tilingBindings = new Set([
    'layout:split-down',
    'layout:close-column',
    'layout:focus-prev-col',
    'layout:focus-next-col',
    'layout:move-pane-left',
    'layout:move-pane-right',
    'layout:move-pane-up',
    'layout:move-pane-down',
    'layout:decrease-col-width',
    'layout:increase-col-width',
    'layout:decrease-pane-height',
    'layout:increase-pane-height',
    'layout:toggle-full-width',
    'layout:float-pane',
    'layout:cycle-width-presets',
    'layout:cycle-width-presets-prev',
    'layout:cycle-height-presets',
    'layout:toggle-column-tabs',
    'layout:pin-column-left',
    'layout:pin-column-right',
    'layout:center-column',
    'layout:equalize',
    'layout:balance-visible-columns',
  ])

  const floatingBindings = new Set([
    'layout:cascade',
    'layout:tile-windows',
  ])

  return bindings.map(b => ({
    ...b,
    when: () => (navigationBindings.has(b.id) || canEdit())
      && overviewClosed()
      && (!tilingBindings.has(b.id) || tilingActive())
      && (!floatingBindings.has(b.id) || !tilingActive()),
  }))
}

// ─── Pane-kind bindings ───────────────────────────────────────────────────────

/**
 * Panes declare bindings via `registerBindings()`. Every one today is an
 * "open/create a pane of kind X" command rather than a binding for the *focused*
  * pane, so they default to the `app` scope (matching the old dispatcher,
 * which merged them with the layout shortcuts behind the same `canEdit` + meta
 * checks). A pane may opt into another scope (e.g. `pane` for focused-pane
 * bindings) by declaring `scope` on the binding.
 *
 * Ids are stamped `pane:<pane id>:<id>` (falling back to the index) so a pane
 * uninstalling can drop its bindings with a single `unregisterByPrefix('pane:')`,
 * and `source: 'pane'` so the settings UI can tag them. The pane id is the
 * qualified `<addon id>:<pane name>`.
 */
function createPaneKindBindings(leader: KeyChord[]): Binding[] {
  // Strip Cmd/Ctrl/Alt from pane-declared keys and prepend the leader chord,
  // so every pane binding activates through the leader key.
  const stripModifiers = (chord: KeyChord): KeyChord => {
    const { key, shift } = chord
    const out: KeyChord = { key }
    if (shift) out.shift = true
    return out
  }

  const bindings: Binding[] = []
  for (const descriptor of paneRegistry.getAll()) {
    const declared: PaneBinding[] = descriptor.registerBindings?.() ?? []
    declared.forEach((paneBinding, i) => {
      const { id, scope, group, ...rest } = paneBinding
      // Prepend leader and strip modifiers from each chord
      const keys: KeySeq = [...leader, ...rest.keys.map(stripModifiers)]
      bindings.push({
        ...rest,
        keys,
        id: `pane:${descriptor.id}:${id ?? i}`,
        scope: scope ?? 'app',
        group: group ?? descriptor.title,
        source: 'pane',
        when: (ctx) => canEdit() && overviewClosed() && (paneBinding.when?.(ctx) ?? true),
      })
    })
  }
  return bindings
}

// ─── ZEMX (sticky focus mode) ─────────────────────────────────────────────────

/**
 * ZEMX is ZEM mode without the leader prefix — entered with `<leader> a`,
 * exited with Escape. While active the `zemx` scope (highest priority) is
 * pushed onto the engine so single keys fire repeatedly (`l l l l` moves
 * focus right four times).
 *
 * Bindings are derived automatically from the layout (and pane) bindings
 * by stripping the leader prefix. Only single-chord-after-leader bindings
 * qualify — multi-chord bindings like `g 1` for session switching don't
 * make sense in sticky mode.
 */
/** Strip the leader prefix from single-chord-after-leader bindings to produce
 *  ZEMX (sticky focus mode) equivalents. Only bindings that are exactly
 *  `leader + 1 chord` qualify; multi-chord bindings are excluded. */
function deriveZemxBindings(bindings: Binding[], leader: KeyChord[]): Binding[] {
  return bindings
    .filter(b => b.keys.length === leader.length + 1)
    .map(b => ({
      ...b,
      id: `zemx:${b.id}`,
      scope: 'zemx' as const,
      keys: [b.keys[b.keys.length - 1]!],
    }))
}

function createZemxBindings(engine: KeybindingEngine, leader: KeyChord[]): Binding[] {
  const enter: Binding = {
    id: 'zemx:enter',
    scope: 'global',
    keys: [...leader, { key: 'a' }],
    description: 'Enter ZEMX mode',
    group: 'ZEMX',
    when: () => canEdit() && overviewClosed(),
    action: () => {
      if (!engine.isScopeActive('zemx')) engine.pushScope('zemx')
    },
  }

  return [
    enter,
    ...deriveZemxBindings(createLayoutBindings(leader), leader),
    ...deriveZemxBindings(createPaneKindBindings(leader), leader),
  ]
}

// ─── Initialize all bindings ──────────────────────────────────────────────────

/**
 * Registers the builtin bindings, attaches the single keydown listener, and
 * keeps pane-kind bindings in sync as panes install/uninstall.
 *
 * Only ever registers ids it owns — components register their own bindings via
 * `useBinding` and a blanket registry wipe here would silently drop them.
 * Safe to call twice (StrictMode double-invokes effects): `register()` is
 * idempotent per id, and `attach()` no-ops when already attached.
 */
// ─── Re-sync all built-in bindings when the leader changes ────────────────────
function registerBuiltins(engine: KeybindingEngine, leader: KeyChord[]) {
  // One notification for the whole re-sync: sweeping three prefixes and then
  // registering ~90 bindings would otherwise rebuild the registry snapshot (and
  // re-render every subscriber) once per mutation.
  engine.registry.batch(() => {
    // Clear all built-in prefixes first
    engine.registry.unregisterByPrefix('global:')
    engine.registry.unregisterByPrefix('layout:')
    engine.registry.unregisterByPrefix('zemx:')
    for (const binding of [...createGlobalBindings(leader), ...createLayoutBindings(leader), ...createZemxBindings(engine, leader)]) {
      engine.registry.register(binding)
    }
  })
}

function registerPaneBindings(engine: KeybindingEngine, leader: KeyChord[]) {
  engine.registry.batch(() => {
    engine.registry.unregisterByPrefix('pane:')
    engine.registry.unregisterByPrefix('zemx:pane:')
    const paneBindings = createPaneKindBindings(leader)
    for (const binding of paneBindings) {
      engine.registry.register(binding)
    }
    for (const binding of deriveZemxBindings(paneBindings, leader)) {
      engine.registry.register(binding)
    }
  })
}

export function initializeKeybindings() {
  const engine = getKeybindingEngine()

  // Register global, layout, and pane bindings
  registerBuiltins(engine, LEADER)
  registerPaneBindings(engine, LEADER)

  // User overrides are pushed as a whole set: the registry re-keys only the
  // bindings whose effective sequence actually changed. Invalid specs are
  // dropped rather than throwing, so one bad hand-edit in config.json can't
  // take down every keybinding at boot.
  const syncOverrides = (keymap: Record<string, string>) => {
    const overrides: Record<string, KeySeq> = {}
    for (const [id, spec] of Object.entries(keymap)) {
      try {
        const keys = parseSpec(spec, { leader: LEADER, throwOnError: true })
        if (keys.length > 0) overrides[id] = keys
      } catch {
        console.warn(`Ignoring invalid keybinding override for ${id}: ${JSON.stringify(spec)}`)
      }
    }
    engine.registry.setOverrides(overrides)
  }
  syncOverrides(useKeymapStore.getState().keymap)
  const unsubscribeKeymap = useKeymapStore.subscribe((s) => syncOverrides(s.keymap))

  // Panes install asynchronously (and can be uninstalled at runtime), so the
  // pane bindings are rebuilt on every registry change rather than read
  // once at startup.
  const syncPanes = () => registerPaneBindings(engine, LEADER)
  const unsubscribePanes = paneRegistry.subscribe(syncPanes)

  // Subscribe to leader changes so the engine stays in sync
  const unsubscribeLeader = useLeaderStore.subscribe((state) => {
    if (state.leaderKey.length > 0) {
      updateLeader(state.leaderKey)
      // Re-sync all built-in bindings and pane bindings with the new leader
      registerBuiltins(engine, LEADER)
      registerPaneBindings(engine, LEADER)
    }
  })

  // Keep the engine's sequence timeout in sync with the setting.
  let lastSequenceTimeout = useSettingsStore.getState().sequenceTimeoutMs
  engine.setSequenceTimeout(lastSequenceTimeout)
  const unsubscribeSequenceTimeout = useSettingsStore.subscribe((state) => {
    if (state.sequenceTimeoutMs === lastSequenceTimeout) return
    lastSequenceTimeout = state.sequenceTimeoutMs
    engine.setSequenceTimeout(state.sequenceTimeoutMs)
  })

  const detach = engine.attach()

  return {
    engine,
    cleanup: () => {
      unsubscribeKeymap()
      unsubscribePanes()
      unsubscribeLeader()
      unsubscribeSequenceTimeout()
      detach()
    },
  }
}

// Re-export types
export type { Binding, KeyChord }
