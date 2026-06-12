import { paneRegistry } from '@maal/pane'
import { useTilingStore } from '@/store/tiling-store'
import { createPane, deletePane, deleteWorkspace } from '@/lib/queries'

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

const savedWidths: Record<number, number> = {}

// ─── Global shortcuts (registered by __root.tsx, dispatched here) ─────────────

let _toggleOverview: () => void
let _setSettingsOpen: (v: boolean) => void
let _setSettingsTab: (v: string) => void
let _setKeybindingsOpen: (v: boolean | ((p: boolean) => boolean)) => void
let _newWorkspace: () => void
let _selectWorkspaceByIndex: (i: number) => void
let _toggleCommandPalette: () => void

export function registerGlobalActions(deps: {
  toggleOverview: () => void
  setSettingsOpen: (v: boolean) => void
  setSettingsTab: (v: string) => void
  setKeybindingsOpen: (v: boolean | ((p: boolean) => boolean)) => void
  newWorkspace: () => void
  selectWorkspaceByIndex: (i: number) => void
  toggleCommandPalette: () => void
}) {
  _toggleOverview = deps.toggleOverview
  _setSettingsOpen = deps.setSettingsOpen
  _setSettingsTab = deps.setSettingsTab
  _setKeybindingsOpen = deps.setKeybindingsOpen
  _newWorkspace = deps.newWorkspace
  _selectWorkspaceByIndex = deps.selectWorkspaceByIndex
  _toggleCommandPalette = deps.toggleCommandPalette
}

export const globalShortcuts: Shortcut[] = [
  {
    displayKey: 'o', meta: true, description: 'Toggle overview', group: 'Global',
    match: (e) => e.key.toLowerCase() === 'o' && !e.shiftKey,
    action: () => _toggleOverview?.(),
  },
  {
    displayKey: 'n', meta: true, shift: true, description: 'New workspace', group: 'Global',
    match: (e) => e.key.toLowerCase() === 'n' && e.shiftKey,
    action: () => _newWorkspace?.(),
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
    displayKey: /^[1-9]$/, meta: true, description: 'Jump to workspace', group: 'Global',
    match: (e) => /^[1-9]$/.test(e.key) && !e.shiftKey,
    action: (e) => _selectWorkspaceByIndex?.(parseInt(e.key, 10) - 1),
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
      const s = useTilingStore.getState()
      const ws = s.workspaces[s.focusedWs]
      const tileIdx = ws?.focusedTile ?? 0
      const tile = ws?.tiles[tileIdx]
      if (!ws || !tile) return
      const kind = tile.panes[tile.focusedPane]?.kind ?? 'terminal'
      const paneCount = tile.panes.length
      createPane({
        workspace_id: ws.id,
        kind,
        name: "",
        width: 1,
        height: 1,
        position: paneCount,
        tile_index: tileIdx,
        pane_index: paneCount,
      }).then(created => {
        useTilingStore.getState().focusNewPane(ws.id, tileIdx, paneCount, created.id)
      }).catch(() => {})
    },
  },
  {
    displayKey: 'w', meta: true, description: 'Close pane', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'w' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      const pane = w?.tiles[w.focusedTile]?.panes[w.tiles[w.focusedTile]?.focusedPane ?? 0]
      if (pane) deletePane(pane.id).catch(() => {})
    },
  },
  {
    displayKey: 'w', meta: true, shift: true, description: 'Close workspace', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'w' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const ws = s.workspaces[s.focusedWs]
      if (ws) deleteWorkspace(ws.id).catch(() => {})
    },
  },
  {
    displayKey: 'c', meta: true, shift: true, description: 'Close tile', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'c' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const ws = s.workspaces[s.focusedWs]
      const tile = ws?.tiles[ws?.focusedTile ?? 0]
      if (!tile) return
      for (const pane of tile.panes) {
        deletePane(pane.id).catch(() => {})
      }
    },
  },
  {
    displayKey: 'h', meta: true, description: 'Focus previous tile', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'h' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w && w.focusedTile > 0) {
        s.focusPane(s.focusedWs, w.focusedTile - 1, w.tiles[w.focusedTile - 1]?.focusedPane ?? 0)
      }
    },
  },
  {
    displayKey: 'l', meta: true, description: 'Focus next tile', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'l' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w && w.focusedTile < w.tiles.length - 1) {
        s.focusPane(s.focusedWs, w.focusedTile + 1, w.tiles[w.focusedTile + 1]?.focusedPane ?? 0)
      }
    },
  },
  {
    displayKey: 'k', meta: true, description: 'Focus previous pane', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'k' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const paneIdx = w.tiles[w.focusedTile]?.focusedPane ?? 0
      if (paneIdx > 0) {
        s.focusPane(s.focusedWs, w.focusedTile, paneIdx - 1)
      } else {
        const prev = s.focusedWs - 1
        if (prev >= 0) s.selectWorkspace(prev)
      }
    },
  },
  {
    displayKey: 'j', meta: true, description: 'Focus next pane', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'j' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const paneIdx = w.tiles[w.focusedTile]?.focusedPane ?? 0
      const totalPanes = w.tiles[w.focusedTile]?.panes.length ?? 1
      if (paneIdx < totalPanes - 1) {
        s.focusPane(s.focusedWs, w.focusedTile, paneIdx + 1)
      } else {
        const next = s.focusedWs + 1
        if (next < s.workspaces.length) s.selectWorkspace(next)
      }
    },
  },
  {
    displayKey: 'h', meta: true, shift: true, description: 'Move pane left', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'h' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.movePaneLeft(s.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0)
    },
  },
  {
    displayKey: 'l', meta: true, shift: true, description: 'Move pane right', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'l' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.movePaneRight(s.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0)
    },
  },
  {
    displayKey: 'k', meta: true, shift: true, description: 'Move pane up', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'k' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.movePaneUp(s.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0)
    },
  },
  {
    displayKey: 'j', meta: true, shift: true, description: 'Move pane down', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'j' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.movePaneDown(s.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0)
    },
  },
  {
    displayKey: '[', meta: true, description: 'Decrease tile width', group: 'Layout',
    match: (e) => e.key === '[' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.applyTileResize(s.focusedWs, w.focusedTile, Math.max(0.1, (w.tileWidths[w.focusedTile] ?? 0.5) - 0.1))
    },
  },
  {
    displayKey: ']', meta: true, description: 'Increase tile width', group: 'Layout',
    match: (e) => e.key === ']' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.applyTileResize(s.focusedWs, w.focusedTile, Math.min(1, (w.tileWidths[w.focusedTile] ?? 0.5) + 0.1))
    },
  },
  {
    displayKey: '[', meta: true, shift: true, description: 'Decrease pane height', group: 'Layout',
    match: (e) => e.key === '[' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.adjustPaneHeight(s.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0, -0.05)
    },
  },
  {
    displayKey: ']', meta: true, shift: true, description: 'Increase pane height', group: 'Layout',
    match: (e) => e.key === ']' && e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (w) s.adjustPaneHeight(s.focusedWs, w.focusedTile, w.tiles[w.focusedTile]?.focusedPane ?? 0, 0.05)
    },
  },
  {
    displayKey: 'f', meta: true, description: 'Toggle full width', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'f' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const tileIdx = w.focusedTile
      const current = w.tileWidths[tileIdx]
      const saved = savedWidths[tileIdx]
      if (saved !== undefined) {
        s.applyTileResize(s.focusedWs, tileIdx, saved)
        delete savedWidths[tileIdx]
      } else {
        savedWidths[tileIdx] = current
        s.applyTileResize(s.focusedWs, tileIdx, 1)
      }
    },
  },
  {
    displayKey: 'r', meta: true, description: 'Cycle width presets', group: 'Layout',
    match: (e) => e.key.toLowerCase() === 'r' && !e.shiftKey,
    action: () => {
      const s = useTilingStore.getState()
      const w = s.workspaces[s.focusedWs]
      if (!w) return
      const current = w.tileWidths[w.focusedTile]
      const presets = [0.33, 0.5, 0.66]
      const next = presets.find(p => p > current + 0.01) ?? presets[0]
      s.applyTileResize(s.focusedWs, w.focusedTile, next)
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
