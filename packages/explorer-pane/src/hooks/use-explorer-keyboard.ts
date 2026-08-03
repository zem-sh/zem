import { useEffect, useRef, useCallback } from 'react'
import { addonCommand } from './use-remote-connection'
import type { InlineInput } from '../types'

interface UseExplorerKeyboardOptions {
  paneId: number
  isFocused: boolean
  rootRef: React.RefObject<HTMLDivElement | null>
  selectedPath: string | null
  selectedPaths: Set<string>
  selectMode: boolean
  currentPath: string | null
  setSelectedPath: (path: string | null) => void
  setSelectedPaths: (paths: Set<string>) => void
  setSelectMode: (mode: boolean) => void
  setShowHidden: (fn: (prev: boolean) => boolean) => void
  setInlineInput: (input: InlineInput | null) => void
  setNotif: (msg: string | null) => void
  loadDirectory: (path: string, addToHistory?: boolean) => void
  goUp: () => void
  goBack: () => void
  goForward: () => void
  goHome: () => void
}

// The explorer is built as a standalone package and must not bundle its own copy
// of the keybinding engine (the app would then have two). Like `__zemPaneRegistry`,
// the engine is reached through the global bridge set by the app's keybinding init.
function getEngine(): any {
  return (window as any).__zemKeybindingEngine
}

interface Chord {
  key: string
  ctrl?: boolean
  shift?: boolean
  alt?: boolean
  meta?: boolean
}

interface LocalBinding {
  name: keyof Actions
  keys: Chord[]
  description: string
}

// Explorer navigation lives in the `local` scope, active only while the pane is
// focused. Plain Vim-style chords (j/k/h/l) can't collide with the ⌘-modified
// global/workspace bindings, and the engine's editable-target guard keeps them
// out of the rename/create input. `gg` exercises the engine's sequence support.
const BINDINGS: LocalBinding[] = [
  { name: 'moveDown', keys: [{ key: 'j' }], description: 'Move down' },
  { name: 'moveUp', keys: [{ key: 'k' }], description: 'Move up' },
  { name: 'open', keys: [{ key: 'l' }], description: 'Open / activate' },
  { name: 'open', keys: [{ key: 'enter' }], description: 'Open / activate' },
  { name: 'goUpDir', keys: [{ key: 'h' }], description: 'Go to parent directory' },
  { name: 'goUpDir', keys: [{ key: '-' }], description: 'Go to parent directory' },
  { name: 'goUpDir', keys: [{ key: '_' }], description: 'Go to parent directory' },
  { name: 'toggleNode', keys: [{ key: 'o' }], description: 'Expand / collapse folder' },
  { name: 'goTop', keys: [{ key: 'g' }, { key: 'g' }], description: 'Jump to top' },
  { name: 'goBottom', keys: [{ key: 'g', shift: true }], description: 'Jump to bottom' },
  { name: 'goBackDir', keys: [{ key: 'h', shift: true }], description: 'Back' },
  { name: 'goForwardDir', keys: [{ key: 'l', shift: true }], description: 'Forward' },
  { name: 'refreshDir', keys: [{ key: 'r' }], description: 'Refresh' },
  { name: 'goHomeDir', keys: [{ key: '~' }], description: 'Go home' },
  { name: 'toggleSelect', keys: [{ key: ' ' }], description: 'Toggle selection' },
  { name: 'toggleSelect', keys: [{ key: 'v' }], description: 'Toggle selection' },
  { name: 'startSelect', keys: [{ key: 'v', shift: true }], description: 'Select mode' },
  { name: 'escapeDir', keys: [{ key: 'escape' }], description: 'Cancel / exit select mode' },
  { name: 'toggleHidden', keys: [{ key: '.' }], description: 'Toggle hidden files' },
  { name: 'deleteSelected', keys: [{ key: 'd' }], description: 'Delete selection' },
  { name: 'newEntry', keys: [{ key: 'n' }], description: 'New file / folder' },
  { name: 'renameEntry', keys: [{ key: 'r', shift: true }], description: 'Rename' },
  { name: 'copyPaths', keys: [{ key: 'c' }], description: 'Copy paths' },
  { name: 'cutPaths', keys: [{ key: 'x' }], description: 'Cut paths' },
  { name: 'halfDown', keys: [{ key: 'd', ctrl: true }], description: 'Half page down' },
  { name: 'halfUp', keys: [{ key: 'u', ctrl: true }], description: 'Half page up' },
]

export function useExplorerKeyboard({
  paneId,
  isFocused,
  rootRef,
  selectedPath,
  selectedPaths,
  selectMode,
  currentPath,
  setSelectedPath,
  setSelectedPaths,
  setSelectMode,
  setShowHidden,
  setInlineInput,
  setNotif,
  loadDirectory,
  goUp,
  goBack,
  goForward,
  goHome,
}: UseExplorerKeyboardOptions) {
  const selectedPathRef = useRef(selectedPath)
  selectedPathRef.current = selectedPath
  const selectedPathsRef = useRef(selectedPaths)
  selectedPathsRef.current = selectedPaths
  const currentPathRef = useRef(currentPath)
  currentPathRef.current = currentPath
  const selectModeRef = useRef(selectMode)
  selectModeRef.current = selectMode
  const selectAnchorRef = useRef(-1)
  const selectBaseRef = useRef(new Set<string>())
  const notifTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const showNotif = useCallback((msg: string) => {
    setNotif(msg)
    if (notifTimer.current) clearTimeout(notifTimer.current)
    notifTimer.current = setTimeout(() => setNotif(null), 2500)
  }, [setNotif])

  const exitSelectMode = useCallback(() => {
    setSelectMode(false)
    selectModeRef.current = false
  }, [setSelectMode])

  const deleteSelected = useCallback(async () => {
    const paths = selectedPathsRef.current.size > 0
      ? Array.from(selectedPathsRef.current)
      : selectedPathRef.current ? [selectedPathRef.current] : []
    if (paths.length === 0) return

    for (const p of paths) {
      try { await addonCommand('delete_entry', { path: p }) }
      catch (e) { console.error('Delete failed:', e) }
    }
    setSelectedPaths(new Set())
    exitSelectMode()
    const itemLabel = paths.length === 1 ? 'item' : 'items'
    showNotif(`Deleted ${paths.length} ${itemLabel}`)
    if (currentPathRef.current) {
      loadDirectory(currentPathRef.current, false)
    }
  }, [setSelectedPaths, exitSelectMode, showNotif, loadDirectory])

  const getRows = () => {
    const root = rootRef.current
    if (!root || !root.isConnected) return []
    const container = root.querySelector<HTMLElement>('[data-entries-container]')
    return container ? Array.from(container.querySelectorAll<HTMLElement>('[data-path]')) : []
  }

  const getCurIndex = (rows: HTMLElement[]) => {
    const selPath = selectedPathRef.current
    if (!selPath) return -1
    return rows.findIndex((row) => row.dataset.path === selPath)
  }

  const pick = (rows: HTMLElement[], index: number) => {
    if (!rows.length) return
    const i = Math.max(0, Math.min(index, rows.length - 1))
    const path = rows[i]?.dataset.path
    if (path) setSelectedPath(path)
  }

  // Handlers read refs at dispatch time (never captured in a binding closure), so
  // bindings stay registered once per focus and always act on fresh state. The
  // table is reassigned each render; the registry actions call through `actionsRef`.
  const actionsRef = useRef<Actions>(null!)
  actionsRef.current = {
    moveDown: () => {
      const rows = getRows()
      if (!rows.length) return
      const cur = getCurIndex(rows)
      const next = cur + 1
      if (selectModeRef.current && cur >= 0) {
        pick(rows, next)
        const from = Math.min(selectAnchorRef.current, next)
        const to = Math.max(selectAnchorRef.current, next)
        const nextSet = new Set(selectBaseRef.current)
        for (let i = from; i <= to; i++) {
          const p = rows[i]?.dataset.path
          if (p) nextSet.add(p)
        }
        setSelectedPaths(nextSet)
      } else {
        pick(rows, next)
      }
    },
    moveUp: () => {
      const rows = getRows()
      if (!rows.length) return
      const cur = getCurIndex(rows)
      const prev = cur - 1
      if (selectModeRef.current && cur >= 0) {
        pick(rows, prev)
        const from = Math.min(selectAnchorRef.current, prev)
        const to = Math.max(selectAnchorRef.current, prev)
        const nextSet = new Set(selectBaseRef.current)
        for (let i = from; i <= to; i++) {
          const p = rows[i]?.dataset.path
          if (p) nextSet.add(p)
        }
        setSelectedPaths(nextSet)
      } else {
        pick(rows, prev)
      }
    },
    open: () => {
      const rows = getRows()
      const cur = getCurIndex(rows)
      if (rows.length && cur >= 0) rows[cur]!.click()
    },
    goUpDir: () => goUp(),
    toggleNode: () => {
      const rows = getRows()
      const cur = getCurIndex(rows)
      if (rows.length && cur >= 0) {
        rows[cur]!.querySelector<HTMLElement>('[data-chevron]')?.click()
      }
    },
    goTop: () => pick(getRows(), 0),
    goBottom: () => {
      const rows = getRows()
      if (rows.length) pick(rows, rows.length - 1)
    },
    goBackDir: () => goBack(),
    goForwardDir: () => goForward(),
    refreshDir: () => {
      if (currentPathRef.current) loadDirectory(currentPathRef.current, false)
    },
    goHomeDir: () => goHome(),
    toggleSelect: () => {
      const path = selectedPathRef.current
      if (!path) return
      const next = new Set(selectedPathsRef.current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      setSelectedPaths(next)
    },
    startSelect: () => {
      const rows = getRows()
      const cur = getCurIndex(rows)
      if (!rows.length || cur < 0) return
      selectAnchorRef.current = cur
      selectBaseRef.current = new Set(selectedPaths)
      const curPath = rows[cur]?.dataset.path
      if (curPath) selectBaseRef.current.add(curPath)
      setSelectMode(true)
      selectModeRef.current = true
      setSelectedPaths(new Set(selectBaseRef.current))
    },
    escapeDir: () => {
      if (selectModeRef.current) exitSelectMode()
      else setSelectedPaths(new Set())
    },
    toggleHidden: () => setShowHidden(prev => !prev),
    newEntry: () => setInlineInput({ mode: 'create' }),
    renameEntry: () => {
      const path = selectedPathRef.current
      if (path) {
        const name = path.split('/').pop() || ''
        setInlineInput({ mode: 'rename', path, name })
      }
    },
    copyPaths: () => {
      const paths = selectedPathsRef.current.size > 0
        ? Array.from(selectedPathsRef.current)
        : selectedPathRef.current ? [selectedPathRef.current] : []
      if (paths.length) {
        navigator.clipboard.writeText(paths.join('\n'))
        showNotif(`Copied ${paths.length} ${paths.length === 1 ? 'item' : 'items'}`)
      }
      exitSelectMode()
    },
    cutPaths: () => {
      const paths = selectedPathsRef.current.size > 0
        ? Array.from(selectedPathsRef.current)
        : selectedPathRef.current ? [selectedPathRef.current] : []
      if (paths.length) {
        navigator.clipboard.writeText(paths.join('\n'))
        showNotif(`Cut ${paths.length} ${paths.length === 1 ? 'item' : 'items'}`)
      }
      exitSelectMode()
    },
    halfDown: () => {
      const rows = getRows()
      const cur = getCurIndex(rows)
      if (rows.length) pick(rows, cur + Math.ceil(rows.length / 2))
    },
    halfUp: () => {
      const rows = getRows()
      const cur = getCurIndex(rows)
      if (rows.length) pick(rows, cur - Math.ceil(rows.length / 2))
    },
    deleteSelected: () => { void deleteSelected() },
  }

  // Local-scope bindings + scope activation live and die with focus. Only one
  // pane is focused at a time, so a single explorer holds the `local` scope and
  // no per-instance `when` guard is needed.
  useEffect(() => {
    if (!isFocused) return
    const engine = getEngine()
    if (!engine) {
      console.warn('[explorer] keybinding engine not available; keyboard nav disabled')
      return
    }
    engine.pushScope('local')
    const ids: string[] = []
    BINDINGS.forEach((b, i) => {
      const id = `local:explorer:${paneId}:${i}`
      ids.push(id)
      engine.registry.register({
        id,
        scope: 'local',
        keys: b.keys,
        description: b.description,
        group: 'Explorer',
        action: () => actionsRef.current[b.name]?.(),
      })
    })
    return () => {
      engine.popScope('local')
      for (const id of ids) engine.registry.unregister(id)
      engine.resetBuffer()
    }
  }, [isFocused, paneId])

  return { deleteSelected, showNotif }
}

interface Actions {
  moveDown: () => void
  moveUp: () => void
  open: () => void
  goUpDir: () => void
  toggleNode: () => void
  goTop: () => void
  goBottom: () => void
  goBackDir: () => void
  goForwardDir: () => void
  refreshDir: () => void
  goHomeDir: () => void
  toggleSelect: () => void
  startSelect: () => void
  escapeDir: () => void
  toggleHidden: () => void
  newEntry: () => void
  renameEntry: () => void
  copyPaths: () => void
  cutPaths: () => void
  halfDown: () => void
  halfUp: () => void
  deleteSelected: () => void
}
