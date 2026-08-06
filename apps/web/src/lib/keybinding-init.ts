import { KeybindingRegistry, KeybindingEngine, parseSpec, type Binding, type KeyChord, type KeySeq } from '@zem/keybinding'
import { paneRegistry } from '@zem/pane'
import type { PaneBinding } from '@zem/pane'
import { useLayoutStore, getActivePanes, getActiveColumns } from '@/store/layout-store'
import { createPane, deletePane, deleteProject, createProject } from '@/lib/queries'
import { useSettingsStore } from '@/store/settings-store'
import { useCommandPaletteStore } from '@/store/command-palette-store'
import { useConnectionStore } from '@/store/connection-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useLeaderStore } from '@/store/leader-store'
import { useZenModeStore } from '@/store/zen-mode-store'
import { toggleFlash } from '@/lib/flash'

// ─── Engine singleton ──────────────────────────────────────────────────────────

let engine: KeybindingEngine | null = null

declare global {
  // Global bridge mirroring `window.__zemPaneRegistry`: pane packages are built
  // standalone (no @zem/keybinding dependency), so they reach the engine through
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
export let LEADER: KeyChord[] = [{ key: ' ' }]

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
      id: 'global:new-project',
      scope: 'global',
      keys: L('n'),
      description: 'New project',
      group: 'Global',
      when: overviewClosed,
      action: () => {
        const count = useLayoutStore.getState().projects.length
        createProject(`untitled ${count + 1}`).catch(() => {})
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
      keys: [...leader, { key: 'i' }, { key: 'i' }],
      description: 'Toggle zen mode',
      group: 'Global',
      when: overviewClosed,
      action: () => useZenModeStore.getState().toggleZen(),
    },
    {
      id: 'global:flash-mode',
      scope: 'global',
      keys: L('z'),
      description: 'Flash: label interactive items',
      group: 'Global',
      when: overviewClosed,
      action: () => toggleFlash(),
    },
    {
      id: 'global:command-palette-next',
      scope: 'global',
      keys: [{ key: 'j', ctrl: true }],
      description: 'Next command palette item',
      group: 'Command Palette',
      when: () => useCommandPaletteStore.getState().open,
      action: () => useCommandPaletteStore.getState().requestMove('next'),
    },
    {
      id: 'global:command-palette-previous',
      scope: 'global',
      keys: [{ key: 'k', ctrl: true }],
      description: 'Previous command palette item',
      group: 'Command Palette',
      when: () => useCommandPaletteStore.getState().open,
      action: () => useCommandPaletteStore.getState().requestMove('previous'),
    },
    // Tab switching owns plain leader + number. Project switching uses the
    // Vim-style `g` namespace (`<leader> g 1` … `<leader> g 9`) so it is
    // reliable across keyboard layouts where Shift+1 becomes `!`.
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `global:jump-project-${i + 1}`,
      scope: 'global' as const,
      keys: [...leader, { key: 'g' }, { key: String(i + 1) }],
      description: `Jump to project ${i + 1}`,
      group: 'Global',
      when: overviewClosed,
      action: () => useLayoutStore.getState().selectProjectByIndex(i),
    })),
  ]
}



// Shared by the layout `f` (full width) and its ZEMX twin.
const savedWidths: Record<string, number> = {}

function createLayoutBindings(leader: KeyChord[]): Binding[] {

  // Every layout binding is leader-prefixed: the leader chord is prepended to a
  // single plain-key chord (no Cmd/Ctrl/Alt). Shift is kept where it
  // distinguishes a variant (e.g. 'd' delete pane vs 'W' close project).
  const L = (key: string, shift?: boolean, ctrl?: boolean): KeyChord[] => {
    const chord: KeyChord = { key }
    if (shift) chord.shift = true
    if (ctrl) chord.ctrl = true
    return [...leader, chord]
  }

  // Layout bindings live in the `workspace` scope: they only fire while a
  // tiling layout is mounted (see TilingLayout). When no workspace is active
  // (welcome screen), the `workspace` scope is inactive and these no-op.
  const bindings: Binding[] = [
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `layout:switch-tab-${i + 1}`,
      scope: 'workspace' as const,
      keys: L(String(i + 1)),
      description: `Switch to tab ${i + 1}`,
      group: 'Layout',
      when: () => canEdit() && overviewClosed(),
      action: () => {
        const s = useLayoutStore.getState()
        const project = s.projects[s.focusedWs]
        const tab = project?.tabs[i]
        if (tab) s.selectTab(tab.id)
      },
    })),
    {
      id: 'layout:split-down',
      scope: 'workspace',
      keys: L('s'),
      description: 'Split pane down',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const project = s.projects[s.focusedWs]
        if (!project) return
        const pane = getActivePanes(project).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const colPanes = getActivePanes(project).filter(p => p.columnId === pane.columnId)
        const colIdx = getActiveColumns(project).findIndex(c => c.id === pane.columnId)
        const tabId = project.focusedTabId ?? project.tabs[0]?.id
        if (!tabId) return
        createPane({
          tab_id: tabId,
          kind: pane.kind,
          name: '',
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
      id: 'layout:close-pane',
      scope: 'workspace',
      keys: L('d'),
      description: 'Delete focused pane',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.projects[s.focusedWs]
        if (w && s.focusedPaneId) deletePane(s.focusedPaneId).catch(() => {})
      },
    },
    {
      id: 'layout:close-project',
      scope: 'workspace',
      keys: L('w', true),
      description: 'Close project',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const project = s.projects[s.focusedWs]
        if (project) deleteProject(project.id).catch(() => {})
      },
    },
    {
      id: 'layout:close-column',
      scope: 'workspace',
      keys: L('c', true),
      description: 'Close column',
      group: 'Layout',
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
      id: 'layout:focus-prev-col',
      scope: 'workspace',
      keys: L('h'),
      description: 'Focus previous column',
      group: 'Layout',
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
      id: 'layout:focus-next-col',
      scope: 'workspace',
      keys: L('l'),
      description: 'Focus next column',
      group: 'Layout',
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
      id: 'layout:focus-prev-pane',
      scope: 'workspace',
      keys: L('k'),
      description: 'Focus previous pane',
      group: 'Layout',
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
      id: 'layout:focus-next-pane',
      scope: 'workspace',
      keys: L('j'),
      description: 'Focus next pane',
      group: 'Layout',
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
      id: 'layout:move-pane-left',
      scope: 'workspace',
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
      scope: 'workspace',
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
      scope: 'workspace',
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
      scope: 'workspace',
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
      scope: 'workspace',
      keys: L('['),
      description: 'Decrease column width',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.projects[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const col = getActiveColumns(w).find(c => c.id === pane.columnId)
        if (col) s.setColumnWidth(s.focusedWs, col.id, Math.max(0.05, col.width - 0.1))
      },
    },
    {
      id: 'layout:increase-col-width',
      scope: 'workspace',
      keys: L(']'),
      description: 'Increase column width',
      group: 'Layout',
      action: () => {
        const s = useLayoutStore.getState()
        const w = s.projects[s.focusedWs]
        if (!w || !s.focusedPaneId) return
        const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
        if (!pane) return
        const col = getActiveColumns(w).find(c => c.id === pane.columnId)
        if (col) s.setColumnWidth(s.focusedWs, col.id, Math.min(1, col.width + 0.1))
      },
    },
    {
      id: 'layout:decrease-pane-height',
      scope: 'workspace',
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
      scope: 'workspace',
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
      scope: 'workspace',
      keys: L('f'),
      description: 'Toggle full width',
      group: 'Layout',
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
          s.setColumnWidth(s.focusedWs, col.id, saved)
          delete savedWidths[col.id]
        } else {
          savedWidths[col.id] = col.width
          s.setColumnWidth(s.focusedWs, col.id, 1)
        }
      },
    },
    {
      id: 'layout:cycle-width-presets',
      scope: 'workspace',
      keys: L('r'),
      description: 'Cycle width presets',
      group: 'Layout',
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
        s.setColumnWidth(s.focusedWs, col.id, next)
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
  ])

  return bindings.map(b => ({
    ...b,
    when: () => (navigationBindings.has(b.id) || canEdit()) && overviewClosed(),
  }))
}

// ─── Pane-kind bindings ───────────────────────────────────────────────────────

/**
 * Panes declare bindings via `registerBindings()`. Every one today is an
 * "open/create a pane of kind X" command rather than a binding for the *focused*
 * pane, so they default to the `workspace` scope (matching the old dispatcher,
 * which merged them with the layout shortcuts behind the same `canEdit` + meta
 * checks). A pane may opt into another scope (e.g. `pane` for focused-pane
 * bindings) by declaring `scope` on the binding.
 *
 * Ids are stamped `pane:<kind>:<id>` (falling back to the index) so a pane
 * uninstalling can drop its bindings with a single `unregisterByPrefix('pane:')`,
 * and `source: 'pane'` so the settings UI can tag them.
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
        id: `pane:${descriptor.kind}:${id ?? i}`,
        scope: scope ?? 'workspace',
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
 * ZEMX is a persistent focus mode entered with `<leader> a`. While it is active
 * the `zemx` scope (highest priority) is pushed onto the engine, so single keys
 * fire repeatedly — `l l l l` moves focus right four times — and the mode only
 * ends on Escape (or a re-entry toggle). Bindings live in the `zemx` scope and
 * are single-chord, in the spirit of vim normal-mode motions.
 */
function createZemxBindings(engine: KeybindingEngine, leader: KeyChord[]): Binding[] {
  const enter = (): Binding => ({      id: 'zemx:enter',

    scope: 'global',
    keys: [...leader, { key: 'a' }],
    description: 'Enter ZEMX mode',
    group: 'ZEMX',
    when: () => canEdit() && overviewClosed(),
    action: () => {
      if (!engine.isScopeActive('zemx')) engine.pushScope('zemx')
    },
  })

  const key = (k: string): Binding['keys'] => [{ key: k }]

  const focus = (dir: 'prev-col' | 'next-col' | 'prev-pane' | 'next-pane'): Binding['action'] => () => {
    const s = useLayoutStore.getState()
    const w = s.projects[s.focusedWs]
    if (!w || !s.focusedPaneId) return
    const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
    if (!pane) return
    if (dir === 'prev-col' || dir === 'next-col') {
      const cols = getActiveColumns(w)
      const ci = cols.findIndex(c => c.id === pane.columnId)
      const target = dir === 'prev-col' ? ci - 1 : ci + 1
      if (target >= 0 && target < cols.length) {
        const panes = getActivePanes(w).filter(p => p.columnId === cols[target]!.id).sort((a, b) => a.rowIndex - b.rowIndex)
        if (panes.length > 0) s.focusPaneById(panes[0]!.id)
      }
    } else {
      const colPanes = getActivePanes(w).filter(p => p.columnId === pane.columnId).sort((a, b) => a.rowIndex - b.rowIndex)
      const ri = colPanes.findIndex(p => p.id === s.focusedPaneId)
      const target = dir === 'prev-pane' ? ri - 1 : ri + 1
      if (target >= 0 && target < colPanes.length) {
        s.focusPaneById(colPanes[target]!.id)
      }
    }
  }

  const splitDown: Binding['action'] = () => {
    const s = useLayoutStore.getState()
    const project = s.projects[s.focusedWs]
    if (!project) return
    const pane = getActivePanes(project).find(p => p.id === s.focusedPaneId)
    if (!pane) return
    const colPanes = getActivePanes(project).filter(p => p.columnId === pane.columnId)
    const colIdx = getActiveColumns(project).findIndex(c => c.id === pane.columnId)
    const tabId = project.focusedTabId ?? project.tabs[0]?.id
    if (!tabId) return
    createPane({
      tab_id: tabId,
      kind: pane.kind,
      name: '',
      width: 1,
      height: 1,
      position: colPanes.length,
      column_idx: colIdx,
      row_idx: colPanes.length,
    }).then(created => {
      useLayoutStore.getState().focusNewPane(project.id, pane.columnId, colPanes.length, created.id)
    }).catch(() => {})
  }

  const closePane: Binding['action'] = () => {
    const s = useLayoutStore.getState()
    const w = s.projects[s.focusedWs]
    if (w && s.focusedPaneId) deletePane(s.focusedPaneId).catch(() => {})
  }

  const resizeCol = (delta: number): Binding['action'] => () => {
    const s = useLayoutStore.getState()
    const w = s.projects[s.focusedWs]
    if (!w || !s.focusedPaneId) return
    const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
    if (!pane) return
    const col = getActiveColumns(w).find(c => c.id === pane.columnId)
    if (col) s.setColumnWidth(s.focusedWs, col.id, Math.min(1, Math.max(0.05, col.width + delta)))
  }

  const toggleFullWidth: Binding['action'] = () => {
    const s = useLayoutStore.getState()
    const w = s.projects[s.focusedWs]
    if (!w || !s.focusedPaneId) return
    const pane = getActivePanes(w).find(p => p.id === s.focusedPaneId)
    if (!pane) return
    const col = getActiveColumns(w).find(c => c.id === pane.columnId)
    if (!col) return
    const saved = savedWidths[col.id]
    if (saved !== undefined) {
      s.setColumnWidth(s.focusedWs, col.id, saved)
      delete savedWidths[col.id]
    } else {
      savedWidths[col.id] = col.width
      s.setColumnWidth(s.focusedWs, col.id, 1)
    }
  }

  const guard: Binding['when'] = () => canEdit() && overviewClosed()
  const mk = (id: string, k: string, description: string, action: Binding['action']): Binding => ({
    id: `zemx:${id}`,
    scope: 'zemx',
    keys: key(k),
    description,
    group: 'ZEMX',
    when: guard,
    action,
  })

  return [
    enter(),
    mk('focus-prev-col', 'h', 'Focus previous column', focus('prev-col')),
    mk('focus-next-col', 'l', 'Focus next column', focus('next-col')),
    mk('focus-prev-pane', 'k', 'Focus previous pane', focus('prev-pane')),
    mk('focus-next-pane', 'j', 'Focus next pane', focus('next-pane')),
    mk('split-down', 's', 'Split pane down', splitDown),
    mk('close-pane', 'd', 'Delete focused pane', closePane),
    mk('decrease-col-width', '[', 'Decrease column width', resizeCol(-0.1)),
    mk('increase-col-width', ']', 'Increase column width', resizeCol(0.1)),
    mk('toggle-full-width', 'f', 'Toggle full width', toggleFullWidth),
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
  // Clear all built-in prefixes first
  engine.registry.unregisterByPrefix('global:')
  engine.registry.unregisterByPrefix('layout:')
  engine.registry.unregisterByPrefix('zemx:')
  for (const binding of [...createGlobalBindings(leader), ...createLayoutBindings(leader), ...createZemxBindings(engine, leader)]) {
    engine.registry.register(binding)
  }
}

function registerPaneBindings(engine: KeybindingEngine, leader: KeyChord[]) {
  engine.registry.unregisterByPrefix('pane:')
  for (const binding of createPaneKindBindings(leader)) {
    engine.registry.register(binding)
  }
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

  const detach = engine.attach()

  return {
    engine,
    cleanup: () => {
      unsubscribeKeymap()
      unsubscribePanes()
      unsubscribeLeader()
      detach()
    },
  }
}

// Re-export types
export type { Binding, KeyChord }