import { useEffect, useRef, useCallback } from 'react'
import { useStore } from '../store'
import { useVCSettings } from '../settings-store'
import type { ChangedFile } from '../types'

export type SelectMode = 'NORMAL' | 'VISUAL' | 'VISUAL_LINE'

interface UseVCKeyboardOptions {
  paneId: number
  isFocused: boolean
  onStage: (path: string) => void
  onUnstage: (path: string) => void
  onDiscard: (path: string) => void
  onShowDiff: (path: string, staged: boolean) => void
  onSwitchTab: (tab: 'git' | 'github') => void
}

function getEngine(): any {
  return (window as any).__zemKeybindingEngine
}

// ── Flatten file tree into a navigable list ──────────────────────────────────
// Currently returns the flat file list from the status. If the tree view
// introduces collapsed folders, this should walk the visible tree instead.
function flattenFiles(files: ChangedFile[]): ChangedFile[] {
  return files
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

const BINDINGS: LocalBinding[] = [
  { name: 'moveDown', keys: [{ key: 'j' }], description: 'Move down' },
  { name: 'moveUp', keys: [{ key: 'k' }], description: 'Move up' },
  { name: 'stageToggle', keys: [{ key: 's' }], description: 'Stage / unstage file' },
  { name: 'discardFile', keys: [{ key: 'd' }], description: 'Discard changes' },
  { name: 'showDiff', keys: [{ key: 'l' }], description: 'Show diff' },
  { name: 'showDiff', keys: [{ key: 'enter' }], description: 'Show diff' },
  { name: 'toggleVisual', keys: [{ key: 'v' }], description: 'Visual mode' },
  { name: 'toggleVisualLine', keys: [{ key: 'v', shift: true }], description: 'Visual line mode' },
  { name: 'yankSelection', keys: [{ key: 'y' }], description: 'Yank (copy) paths' },
  { name: 'switchTab', keys: [{ key: 'tab' }], description: 'Switch to GitHub tab' },
  { name: 'goTop', keys: [{ key: 'g' }, { key: 'g' }], description: 'Jump to top' },
  { name: 'goBottom', keys: [{ key: 'g', shift: true }], description: 'Jump to bottom' },
  { name: 'escapeDir', keys: [{ key: 'escape' }], description: 'Exit visual mode' },
  { name: 'toggleSelect', keys: [{ key: ' ' }], description: 'Toggle selection' },
]

export function useVCKeyboard({
  paneId,
  isFocused,
  onStage,
  onUnstage,
  onDiscard,
  onShowDiff,
  onSwitchTab,
}: UseVCKeyboardOptions) {
  const selectedFile = useStore(s => s.selectedFile)
  const setSelectedFile = useStore(s => s.setSelectedFile)
  const visualSelection = useStore(s => s.visualSelection)
  const setVisualSelection = useStore(s => s.setVisualSelection)
  const status = useStore(s => s.status)
  const activeTab = useStore(s => s.activeTab)
  const { confirmDiscard } = useVCSettings()

  const selectedFileRef = useRef(selectedFile)
  selectedFileRef.current = selectedFile
  const visualSelectionRef = useRef(visualSelection)
  visualSelectionRef.current = visualSelection
  const statusRef = useRef(status)
  statusRef.current = status
  const selectModeRef = useRef<SelectMode>('NORMAL')
  const selectAnchorRef = useRef(-1)
  const selectBaseRef = useRef(new Set<string>())

  const setGlobalMode = (mode: SelectMode) => {
    ;(window as any).__zemSetSelectMode?.(mode)
  }

  const getFiles = useCallback((): ChangedFile[] => {
    const s = statusRef.current
    if (!s?.files) return []
    return flattenFiles(s.files)
  }, [])

  const getCurIndex = useCallback((files: ChangedFile[]) => {
    const path = selectedFileRef.current
    if (!path) return -1
    return files.findIndex((f) => f.path === path)
  }, [])

  const pick = useCallback((files: ChangedFile[], index: number) => {
    if (!files.length) return
    const i = Math.max(0, Math.min(index, files.length - 1))
    const f = files[i]
    if (f) setSelectedFile(f.path)
  }, [setSelectedFile])

  const exitSelectMode = useCallback((clearSelection = false) => {
    selectModeRef.current = 'NORMAL'
    setGlobalMode('NORMAL')
    if (clearSelection) {
      setVisualSelection([])
    }
  }, [setVisualSelection])

  const enterVisualMode = useCallback((mode: 'VISUAL' | 'VISUAL_LINE') => {
    const files = getFiles()
    const cur = getCurIndex(files)
    if (!files.length || cur < 0) return
    selectAnchorRef.current = cur
    selectBaseRef.current = new Set(visualSelectionRef.current)
    const curPath = files[cur]?.path
    if (curPath) {
      if (selectBaseRef.current.has(curPath)) {
        selectBaseRef.current.delete(curPath)
      } else {
        selectBaseRef.current.add(curPath)
      }
    }
    selectModeRef.current = mode
    setVisualSelection(Array.from(selectBaseRef.current))
    setGlobalMode(mode)
  }, [getFiles, getCurIndex, setVisualSelection])

  const actionsRef = useRef<Actions>(null!)
  actionsRef.current = {
    moveDown: () => {
      const files = getFiles()
      if (!files.length) return
      const cur = getCurIndex(files)
      const next = cur + 1
      if (selectModeRef.current !== 'NORMAL' && cur >= 0) {
        pick(files, next)
        const from = Math.min(selectAnchorRef.current, next)
        const to = Math.max(selectAnchorRef.current, next)
        const nextSet = new Set(selectBaseRef.current)
        for (let i = from; i <= to; i++) {
          const p = files[i]?.path
          if (p) nextSet.add(p)
        }
        setVisualSelection(Array.from(nextSet))
      } else {
        pick(files, next)
      }
    },
    moveUp: () => {
      const files = getFiles()
      if (!files.length) return
      const cur = getCurIndex(files)
      const prev = cur - 1
      if (selectModeRef.current !== 'NORMAL' && cur >= 0) {
        pick(files, prev)
        const from = Math.min(selectAnchorRef.current, prev)
        const to = Math.max(selectAnchorRef.current, prev)
        const nextSet = new Set(selectBaseRef.current)
        for (let i = from; i <= to; i++) {
          const p = files[i]?.path
          if (p) nextSet.add(p)
        }
        setVisualSelection(Array.from(nextSet))
      } else {
        pick(files, prev)
      }
    },
    stageToggle: () => {
      const files = getFiles()
      const sel = visualSelectionRef.current
      const inVisual = selectModeRef.current !== 'NORMAL' && sel.length > 0
      if (inVisual) {
        for (const path of sel) {
          const f = files.find(x => x.path === path)
          if (f) {
            if (f.staged) onUnstage(path)
            else onStage(path)
          }
        }
        exitSelectMode(true)
      } else {
        const path = selectedFileRef.current
        if (!path) return
        const f = files.find(x => x.path === path)
        if (f) {
          if (f.staged) onUnstage(path)
          else onStage(path)
        }
      }
    },
    discardFile: () => {
      const files = getFiles()
      const sel = visualSelectionRef.current
      const inVisual = selectModeRef.current !== 'NORMAL' && sel.length > 0
      const paths = inVisual
        ? sel
        : selectedFileRef.current ? [selectedFileRef.current] : []

      if (!paths.length) return

      if (confirmDiscard && !window.confirm(`Discard changes to ${paths.length} file(s)?`)) return

      for (const path of paths) {
        const f = files.find(x => x.path === path)
        if (f && f.status !== 'untracked') onDiscard(path)
      }
      if (inVisual) exitSelectMode(true)
    },
    showDiff: () => {
      const path = selectedFileRef.current
      if (!path) return
      const files = getFiles()
      const f = files.find(x => x.path === path)
      onShowDiff(path, f?.staged ?? false)
    },
    toggleVisual: () => {
      const current = selectModeRef.current
      if (current === 'VISUAL') {
        exitSelectMode(false)
      } else if (current === 'VISUAL_LINE') {
        selectModeRef.current = 'VISUAL'
        setGlobalMode('VISUAL')
      } else {
        enterVisualMode('VISUAL')
      }
    },
    toggleVisualLine: () => {
      const current = selectModeRef.current
      if (current === 'VISUAL_LINE') {
        exitSelectMode(false)
      } else if (current === 'VISUAL') {
        selectModeRef.current = 'VISUAL_LINE'
        setGlobalMode('VISUAL_LINE')
      } else {
        enterVisualMode('VISUAL_LINE')
      }
    },
    yankSelection: () => {
      const sel = visualSelectionRef.current
      const paths = sel.length > 0
        ? sel
        : selectedFileRef.current ? [selectedFileRef.current] : []
      if (paths.length) {
        navigator.clipboard.writeText(paths.join('\n'))
      }
      exitSelectMode(true)
    },
    switchTab: () => {
      onSwitchTab(activeTab === 'git' ? 'github' : 'git')
    },
    goTop: () => pick(getFiles(), 0),
    goBottom: () => {
      const files = getFiles()
      if (files.length) pick(files, files.length - 1)
    },
    escapeDir: () => {
      if (selectModeRef.current !== 'NORMAL') {
        exitSelectMode(true)
      }
    },
    toggleSelect: () => {
      const path = selectedFileRef.current
      if (!path) return
      const arr = visualSelectionRef.current
      const next = arr.includes(path)
        ? arr.filter(p => p !== path)
        : [...arr, path]
      setVisualSelection(next)
    },
  }

  useEffect(() => {
    if (!isFocused) return
    const engine = getEngine()
    if (!engine) return
    engine.pushScope('local')
    const ids: string[] = []
    BINDINGS.forEach((b, i) => {
      const id = `local:vc:${paneId}:${i}`
      ids.push(id)
      engine.registry.register({
        id,
        scope: 'local',
        keys: b.keys,
        description: b.description,
        group: 'Version Control',
        action: () => actionsRef.current[b.name]?.(),
      })
    })
    return () => {
      engine.popScope('local')
      for (const id of ids) engine.registry.unregister(id)
      engine.resetBuffer()
    }
  }, [isFocused, paneId])

  return { exitSelectMode }
}

interface Actions {
  moveDown: () => void
  moveUp: () => void
  stageToggle: () => void
  discardFile: () => void
  showDiff: () => void
  toggleVisual: () => void
  toggleVisualLine: () => void
  yankSelection: () => void
  switchTab: () => void
  goTop: () => void
  goBottom: () => void
  escapeDir: () => void
  toggleSelect: () => void
}
