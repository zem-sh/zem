import { paneRegistry } from '@zem/pane'
import { useLayoutStore, getActivePanes, getActiveColumns } from '@/store/layout-store'
import { createPane, deletePane, deleteProject } from '@/lib/queries'

export interface Shortcut {
  displayKey: string | RegExp
  meta?: boolean
  shift?: boolean
  description: string
  group: string
  match: (e: KeyboardEvent) => boolean
  action: (e: KeyboardEvent) => void
}

// ─── Match helpers ────────────────────────────────────────────────────────────

function exact(k: string): (e: KeyboardEvent) => boolean {
  return (e) => e.key.toLowerCase() === k
}

function regex(r: RegExp): (e: KeyboardEvent) => boolean {
  return (e) => r.test(e.key)
}

// ─── Module-level state for shortcuts that need it ────────────────────────────

const savedWidths: Record<string, number> = {}

// ─── Global shortcuts (registered by __root.tsx, dispatched here) ─────────────

let _toggleOverview: () => void
let _setSettingsOpen: (v: boolean) => void
let _setSettingsTab: (v: string) => void
let _setKeybindingsOpen: (v: boolean | ((p: boolean) => boolean)) => void
let _newProject: () => void
let _selectProjectByIndex: (i: number) => void
let _toggleCommandPalette: () => void

export function registerGlobalActions(deps: {
  toggleOverview: () => void
  setSettingsOpen: (v: boolean) => void
  setSettingsTab: (v: string) => void
  setKeybindingsOpen: (v: boolean | ((p: boolean) => boolean)) => void
  newProject: () => void
  selectProjectByIndex: (i: number) => void
  toggleCommandPalette: () => void
}) {
  _toggleOverview = deps.toggleOverview
  _setSettingsOpen = deps.setSettingsOpen
  _setSettingsTab = deps.setSettingsTab
  _setKeybindingsOpen = deps.setKeybindingsOpen
  _newProject = deps.newProject
  _selectProjectByIndex = deps.selectProjectByIndex
  _toggleCommandPalette = deps.toggleCommandPalette
}

export const globalShortcuts: Shortcut[] = [
  {
    displayKey: 'o', meta: true, description: 'Toggle overview', group: 'Global',
    match: (e) => e.key.toLowerCase() === 'o' && !e.shiftKey,
    action: () => _toggleOverview?.(),
  },
  {
    displayKey: 'n', meta: true, shift: true, description: 'New project', group: 'Global',
    match: (e) => e.key.toLowerCase() === 'n' && e.shiftKey,
    action: () => _newProject?.(),
  },
  {
    displayKey: ',', meta: true, description: 'Open settings', group: 'Global',
    match: (e) => e.key === ',',
    action: () => { _setSettingsOpen?.(true); _setSettingsTab?.('general') },
  },
  {
    displayKey: '?', meta: true, description: 'Show keybindings', group: 'Global',
    match: (e) => e.key === '?' || (e.key === '/' && e.shiftKey),
    action: () => _setKeybindingsOpen?.((p: boolean) => !p),
  },
  {
    displayKey: /^[1-9]$/, meta: true, description: 'Jump to project', group: 'Global',
    match: (e) => /^[1-9]$/.test(e.key) && !e.shiftKey,
    action: (e) => _selectProjectByIndex?.(parseInt(e.key, 10) - 1),
  },
  {
    displayKey: 'p', meta: true, description: 'Toggle command palette', group: 'Global',
    match: (e) => e.key.toLowerCase() === 'p' && !e.shiftKey,
    action: () => _toggleCommandPalette?.(),
  },
]

// ─── Layout shortcuts (dispatched from tiling.tsx) ────────────────────────────

export const layoutShortcuts: Shortcut[] = [
  {
    displayKey: 's', meta: true, description: 'Split pane down', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 's' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const project = s.projects[s.focusedWs]
      if (!project) return
      const pane = getActivePanes(project).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const colPanes = getActivePanes(project).filter(p => p.columnId === pane.columnId)
      const colIdx = getActiveColumns(project).findIndex(c => c.id === pane.columnId)
      const tabId= project.focusedTabId ?? project.tabs[0]?.id
      if (!tabId) return
      createPane({
        tab_id: tabId,
        kind: pane.kind,
        name: "",
        width: 1,
        height: 1,
        position: colPanes.length,
        column_idx: colIdx,
        row_idx: colPanes.length,
      }).then(created => {
        useLayoutStore.getState().focusNewPane(project.id, pane.columnId, colPanes.length, created.id)
      }).catch(() => {})
    },
  },
  {
    displayKey: 'w', meta: true, description: 'Close pane', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'w' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (w && s.focusedPaneId) deletePane(s.focusedPaneId).catch(() => {})
    },
  },
  {
    displayKey: 'w', meta: true, shift: true, description: 'Close project', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'w' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const project = s.projects[s.focusedWs]
      if (project) deleteProject(project.id).catch(() => {})
    },
  },
  {
    displayKey: 'c', meta: true, shift: true, description: 'Close column', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'c' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const project = s.projects[s.focusedWs]
      if (!project || !s.focusedPaneId) return
      const pane = getActivePanes(project).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const colPanes = getActivePanes(project).filter(p => p.columnId === pane.columnId)
      for (const p of colPanes) {
        deletePane(p.id).catch(() => {})
      }
    },
  },
  {
    displayKey: 'h', meta: true, description: 'Focus previous column', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'h' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const ci = getActiveColumns(w).findIndex(c => c.id === pane.columnId)
      if (ci > 0) {
        const prevCol = getActiveColumns(w)[ci - 1]!
        const prevPanes = getActivePanes(w).filter(p => p.columnId === prevCol.id).sort((a, b) => a.rowIndex - b.rowIndex)
        if (prevPanes.length > 0) s.focusPaneById(prevPanes[0]!.id)
      }
    },
  },
  {
    displayKey: 'l', meta: true, description: 'Focus next column', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'l' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const ci = getActiveColumns(w).findIndex(c => c.id === pane.columnId)
      if (ci < getActiveColumns(w).length - 1) {
        const nextCol = getActiveColumns(w)[ci + 1]!
        const nextPanes = getActivePanes(w).filter(p => p.columnId === nextCol.id).sort((a, b) => a.rowIndex - b.rowIndex)
        if (nextPanes.length > 0) s.focusPaneById(nextPanes[0]!.id)
      }
    },
  },
  {
    displayKey: 'k', meta: true, description: 'Focus previous pane', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'k' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const colPanes = getActivePanes(w).filter(p => p.columnId === pane.columnId).sort((a, b) => a.rowIndex - b.rowIndex)
      const ri = colPanes.findIndex(p => p.id === s.focusedPaneId)
      if (ri > 0) {
        s.focusPaneById(colPanes[ri - 1]!.id)
      } else {
        const prev = s.focusedWs - 1
        if (prev >= 0) s.selectProject(prev)
      }
    },
  },
  {
    displayKey: 'j', meta: true, description: 'Focus next pane', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'j' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const colPanes = getActivePanes(w).filter(p => p.columnId === pane.columnId).sort((a, b) => a.rowIndex - b.rowIndex)
      const ri = colPanes.findIndex(p => p.id === s.focusedPaneId)
      if (ri < colPanes.length - 1) {
        s.focusPaneById(colPanes[ri + 1]!.id)
      } else {
        const next = s.focusedWs + 1
        if (next < s.projects.length) s.selectProject(next)
      }
    },
  },
  {
    displayKey: 'h', meta: true, shift: true, description: 'Move pane left', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'h' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      if (s.focusedPaneId) s.movePaneLeft(s.focusedWs, s.focusedPaneId)
    },
  },
  {
    displayKey: 'l', meta: true, shift: true, description: 'Move pane right', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'l' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      if (s.focusedPaneId) s.movePaneRight(s.focusedWs, s.focusedPaneId)
    },
  },
  {
    displayKey: 'k', meta: true, shift: true, description: 'Move pane up', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'k' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      if (s.focusedPaneId) s.movePaneUp(s.focusedWs, s.focusedPaneId)
    },
  },
  {
    displayKey: 'j', meta: true, shift: true, description: 'Move pane down', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'j' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      if (s.focusedPaneId) s.movePaneDown(s.focusedWs, s.focusedPaneId)
    },
  },
  {
    displayKey: '[', meta: true, description: 'Decrease column width', group: 'Layout',
    match: (e) => e.key === '[' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const col = getActiveColumns(w).find(c => c.id === pane.columnId)
      if (col) s.applyColumnResize(s.focusedWs, col.id, Math.max(0.05, col.width - 0.1))
    },
  },
  {
    displayKey: ']', meta: true, description: 'Increase column width', group: 'Layout',
    match: (e) => e.key === ']' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const col = getActiveColumns(w).find(c => c.id === pane.columnId)
      if (col) s.applyColumnResize(s.focusedWs, col.id, Math.min(1, col.width + 0.1))
    },
  },
  {
    displayKey: '[', meta: true, shift: true, description: 'Decrease pane height', group: 'Layout',
    match: (e) => e.key === '[' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      if (s.focusedPaneId) s.adjustPaneHeight(s.focusedWs, s.focusedPaneId, -0.05)
    },
  },
  {
    displayKey: ']', meta: true, shift: true, description: 'Increase pane height', group: 'Layout',
    match: (e) => e.key === ']' && e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      if (s.focusedPaneId) s.adjustPaneHeight(s.focusedWs, s.focusedPaneId, 0.05)
    },
  },
  {
    displayKey: 'f', meta: true, description: 'Toggle full width', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'f' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const col = getActiveColumns(w).find(c => c.id === pane.columnId)
      if (!col) return
      const saved = savedWidths[col.id]
      if (saved !== undefined) {
        s.applyColumnResize(s.focusedWs, col.id, saved)
        delete savedWidths[col.id]
      } else {
        savedWidths[col.id] = col.width
        s.applyColumnResize(s.focusedWs, col.id, 1)
      }
    },
  },
  {
    displayKey: 'r', meta: true, description: 'Cycle width presets', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'r' && !e.shiftKey,
    action: () => {
      const s = useLayoutStore.getState()
      const w = s.projects[s.focusedWs]
      if (!w || !s.focusedPaneId) return
      const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
      if (!pane) return
      const col = getActiveColumns(w).find(c => c.id === pane.columnId)
      if (!col) return
      const presets = [0.33, 0.5, 0.66]
      const next = presets.find(p => p > col.width + 0.01) ?? presets[0]
      s.applyColumnResize(s.focusedWs, col.id, next)
    },
  },
]

// ─── Pane shortcuts (dynamic from registry) ───────────────────────────────────

export function getPaneShortcuts(): Shortcut[] {
  return paneRegistry.getAll().flatMap(pane => {
    const shortcuts = pane.registerKeyboardShortcuts?.() ?? []
    return shortcuts.map(sc => ({
      displayKey: sc.key,
      meta: sc.meta,
      shift: sc.shift,
      description: sc.description,
      group: 'Panes' as const,
      match: (e: KeyboardEvent) => {
        const key = e.key.toLowerCase()
        return sc.key === key && !!sc.meta === e.metaKey && (sc.shift ?? false) === e.shiftKey
      },
      action: () => sc.action(),
    }))
  })
}

// ─── Explorer shortcuts (display-only, dispatched by use-explorer-keyboard.ts) ─

export const explorerShortcuts: Shortcut[] = [
  { displayKey: 'j', description: 'Move selection down', group: 'Explorer', match: exact('j'), action: () => {} },
  { displayKey: 'k', description: 'Move selection up', group: 'Explorer', match: exact('k'), action: () => {} },
  { displayKey: 'l', description: 'Open selected item', group: 'Explorer', match: exact('l'), action: () => {} },
  { displayKey: 'h', description: 'Go up one directory', group: 'Explorer', match: exact('h'), action: () => {} },
  { displayKey: 'o', description: 'Toggle expand/collapse', group: 'Explorer', match: exact('o'), action: () => {} },
  { displayKey: /^g$/, description: 'Go to top (gg)', group: 'Explorer', match: regex(/^g$/), action: () => {} },
  { displayKey: 'G', description: 'Go to bottom', group: 'Explorer', match: (e) => e.key === 'G', action: () => {} },
  { displayKey: 'H', description: 'Navigate back', group: 'Explorer', match: (e) => e.key === 'H', action: () => {} },
  { displayKey: 'L', description: 'Navigate forward', group: 'Explorer', match: (e) => e.key === 'L', action: () => {} },
  { displayKey: 'r', description: 'Refresh directory', group: 'Explorer', match: exact('r'), action: () => {} },
  { displayKey: '~', description: 'Go to home directory', group: 'Explorer', match: exact('~'), action: () => {} },
  { displayKey: '-', description: 'Go up one directory', group: 'Explorer', match: exact('-'), action: () => {} },
  { displayKey: ' ', description: 'Toggle multi-select', group: 'Explorer', match: exact(' '), action: () => {} },
  { displayKey: 'v', description: 'Toggle multi-select', group: 'Explorer', match: exact('v'), action: () => {} },
  { displayKey: 'V', description: 'Enter visual select mode', group: 'Explorer', match: (e) => e.key === 'V', action: () => {} },
  { displayKey: 'Escape', description: 'Exit select mode', group: 'Explorer', match: exact('escape'), action: () => {} },
  { displayKey: '.', description: 'Toggle hidden files', group: 'Explorer', match: exact('.'), action: () => {} },
  { displayKey: 'd', description: 'Delete selected', group: 'Explorer', match: exact('d'), action: () => {} },
  { displayKey: 'n', description: 'New file', group: 'Explorer', match: exact('n'), action: () => {} },
  { displayKey: 'R', description: 'Rename selected', group: 'Explorer', match: (e) => e.key === 'R', action: () => {} },
  { displayKey: 'c', description: 'Copy selected', group: 'Explorer', match: exact('c'), action: () => {} },
  { displayKey: 'x', description: 'Cut selected', group: 'Explorer', match: exact('x'), action: () => {} },
  { displayKey: 'p', description: 'Paste from clipboard', group: 'Explorer', match: exact('p'), action: () => {} },
  { displayKey: 'u', description: 'Undo last operation', group: 'Explorer', match: exact('u'), action: () => {} },
]

// ─── Display helpers ──────────────────────────────────────────────────────────

export function getAllShortcuts(): Shortcut[] {
  return [...globalShortcuts, ...layoutShortcuts, ...getPaneShortcuts(), ...explorerShortcuts]
}

export function getShortcutsByGroup(): { label: string; bindings: { keys: string[]; description: string }[] }[] {
  const all = getAllShortcuts()
  const groups = new Map<string, { keys: string[]; description: string }[]>()

  for (const s of all) {
    const keys: string[] = []
    if (s.meta) keys.push('⌘')
    if (s.shift) keys.push('⇧')
    if (typeof s.displayKey === 'string') {
      keys.push(s.displayKey === ' ' ? 'Space' : s.displayKey === 'escape' ? 'Escape' : s.displayKey.toUpperCase())
    } else {
      keys.push(s.displayKey.source.replace(/[\^$]/g, ''))
    }
    const existing = groups.get(s.group) ?? []
    existing.push({ keys, description: s.description })
    groups.set(s.group, existing)
  }

  const order = ['Global', 'Layout', 'Panes', 'Explorer']
  return order.filter(g => groups.has(g)).map(g => ({ label: g, bindings: groups.get(g)! }))
}
