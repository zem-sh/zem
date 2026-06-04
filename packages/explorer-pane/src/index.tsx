import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Loader2, Folder } from 'lucide-react'
import { usePane, paneRegistry, type PaneComponentProps } from '@maal/pane'
import type { FileEntry, InlineInput } from './types'
import { sortEntries } from './utils'
import { setSelectedPath as storeSetSelectedPath } from './store'
import { Toolbar } from './components/toolbar'
import { ColumnHeader } from './components/column-header'
import { InlineInput as InlineInputComponent } from './components/inline-input'
import { StatusBar } from './components/status-bar'
import { TreeNode } from './components/tree-node'
import { useColumnResize } from './hooks/use-column-resize'
import { useExplorerKeyboard } from './hooks/use-explorer-keyboard'
import './index.css'

export function ExplorerPane({ paneUuid, isFocused }: PaneComponentProps) {
  const [currentPath, setCurrentPath] = useState<string | null>(null)
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [selectedPath, _setSelectedPath] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [treeKey, setTreeKey] = useState(0)
  const [notif, setNotif] = useState<string | null>(null)
  const [inlineInput, setInlineInput] = useState<InlineInput | null>(null)
  const [restoreSel, setRestoreSel] = useState<string | null | undefined>(undefined)

  const entriesContainerRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLDivElement>(null)
  const pendingPathRef = useRef<string | null>(null)
  const restoreScrollTopRef = useRef(0)
  const restoreSelRef = useRef(restoreSel)
  restoreSelRef.current = restoreSel
  const loadDirectoryRef = useRef<(path: string, addToHistory?: boolean) => Promise<void>>(null!)

  const { rootRef } = usePane(
    paneUuid,
    isFocused,
    () => entriesContainerRef.current?.focus(),
    (action, path) => {
      if (action === 'refresh' && currentPath) {
        loadDirectory(currentPath, false)
      } else if (action === 'copy' && path) {
        invoke("copy_to_clipboard", { paths: [path] }).then(() => setNotif("Copied"))
      } else if (action === 'cut' && path) {
        invoke("cut_to_clipboard", { paths: [path] }).then(() => setNotif("Cut"))
      } else if (action === 'paste' && currentPath) {
        invoke<string>("paste_clipboard", { destDir: currentPath }).then((msg) => {
          setNotif(msg)
          setTreeKey(k => k + 1)
          loadDirectory(currentPath, false)
        })
      } else if (action === 'delete' && path) {
        invoke("delete_entry", { path }).then(() => {
          setNotif("Deleted")
          setTreeKey(k => k + 1)
          if (currentPath) loadDirectory(currentPath, false)
        })
      } else if (action === 'new-file') {
        setInlineInput({ mode: 'create' })
      } else if (action === 'rename' && path) {
        const name = path.split('/').pop() || ''
        setInlineInput({ mode: 'rename', path, name })
      }
    },
  )

  const setSelectedPath = useCallback((path: string | null) => {
    _setSelectedPath(path)
    storeSetSelectedPath(paneUuid, path)
  }, [paneUuid])

  const { colWidths, startResize } = useColumnResize()

  // ── Navigation ─────────────────────────────────────────────────────────────
  const loadDirectory = useCallback(async (path: string, addToHistory = true) => {
    setLoading(true)
    setError(null)
    try {
      const result = await invoke<FileEntry[]>("list_directory", { path })
      const sorted = sortEntries(result)
      setEntries(sorted)
      setCurrentPath(path)
      setSelectedPath(null)
      const pendingPath = pendingPathRef.current
      pendingPathRef.current = null
      if (pendingPath) {
        const found = sorted.find(e => e.path === pendingPath)
        if (found) {
          setSelectedPath(found.path)
        } else if (sorted.length) {
          const first = showHidden ? sorted[0] : (sorted.find(e => !e.name.startsWith(".")) ?? sorted[0])
          setSelectedPath(first.path)
        }
      } else if (sorted.length && restoreSelRef.current === undefined) {
        const first = showHidden ? sorted[0] : (sorted.find(e => !e.name.startsWith(".")) ?? sorted[0])
        setSelectedPath(first.path)
      }

      if (addToHistory) {
        const newHistory = history.slice(0, historyIndex + 1)
        if (newHistory[newHistory.length - 1] !== path) {
          newHistory.push(path)
        }
        setHistory(newHistory)
        setHistoryIndex(newHistory.length - 1)
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }, [showHidden, history, historyIndex, setSelectedPath])

  loadDirectoryRef.current = loadDirectory

  const goUp = useCallback(() => {
    if (!currentPath) return
    const parts = currentPath.split('/')
    if (parts.length <= 1) return
    parts.pop()
    const newPath = parts.join('/') || '/'
    pendingPathRef.current = currentPath
    loadDirectory(newPath)
  }, [currentPath, loadDirectory])

  const goBack = useCallback(() => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1
      setHistoryIndex(newIndex)
      pendingPathRef.current = currentPath
      loadDirectory(history[newIndex], false)
    }
  }, [historyIndex, history, currentPath, loadDirectory])

  const goForward = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1
      setHistoryIndex(newIndex)
      loadDirectory(history[newIndex], false)
    }
  }, [historyIndex, history, loadDirectory])

  const goHome = useCallback(() => {
    invoke<string>("home_dir").then((home) => loadDirectory(home))
  }, [loadDirectory])

  const refresh = useCallback(() => {
    if (currentPath) loadDirectory(currentPath, false)
  }, [currentPath, loadDirectory])

  const handleNavigate = useCallback((path: string) => {
    loadDirectory(path, true)
  }, [loadDirectory])

  const handleSelect = useCallback((path: string, _isDir: boolean) => {
    setSelectedPath(path)
    setSelectedPaths(new Set())
  }, [setSelectedPath])

  // ── Keyboard ───────────────────────────────────────────────────────────────
  useExplorerKeyboard({
    isFocused,
    rootRef,
    entriesContainerRef,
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
  })

  // ── Inline input ───────────────────────────────────────────────────────────
  const inlineInputRef = useRef(inlineInput)
  inlineInputRef.current = inlineInput
  const currentPathRef = useRef(currentPath)
  currentPathRef.current = currentPath

  const submitInlineInput = async (value: string) => {
    const input = inlineInputRef.current
    if (!input || !currentPathRef.current) return
    if (input.mode === 'create') {
      const isDir = value.endsWith('/')
      const clean = isDir ? value.slice(0, -1) : value
      if (!clean) { setInlineInput(null); return }
      const full = currentPathRef.current + '/' + clean
      try { await invoke("create_entry", { path: full, isDir }) }
      catch (e) { console.error('Create failed:', e) }
      setTreeKey(k => k + 1)
      setRestoreSel(full)
      loadDirectoryRef.current(currentPathRef.current, false)
    } else {
      const parent = input.path.substring(0, input.path.lastIndexOf('/'))
      const newPath = parent + '/' + value
      try { await invoke("rename_entry", { oldPath: input.path, newPath }) }
      catch (e) { console.error('Rename failed:', e) }
      setTreeKey(k => k + 1)
      setRestoreSel(newPath)
      loadDirectoryRef.current(currentPathRef.current, false)
    }
    setInlineInput(null)
  }

  const cancelInlineInput = () => setInlineInput(null)

  // ── Initial load ───────────────────────────────────────────────────────────
  useEffect(() => {
    invoke<string>("home_dir")
      .then((home) => loadDirectory(home, true))
      .catch((e) => {
        setError(String(e))
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    if (currentPath) loadDirectory(currentPath, false)
  }, [showHidden])

  // ── Selection indicator ────────────────────────────────────────────────────
  useLayoutEffect(() => {
    const el = indicatorRef.current
    if (!el) return
    if (!selectedPath) { el.style.display = 'none'; return }
    const container = entriesContainerRef.current
    if (!container || !container.isConnected) { el.style.display = 'none'; return }
    const escaped = selectedPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const row = container.querySelector<HTMLElement>(`[data-path="${escaped}"]`)
    if (!row) { el.style.display = 'none'; return }
    el.style.display = 'block'
    el.style.top = `${row.offsetTop}px`
    el.style.height = `${row.offsetHeight}px`
    row.scrollIntoView({ block: 'nearest' })
  }, [selectedPath, selectedPaths, entries])

  // ── Restore selection after reload ─────────────────────────────────────────
  useEffect(() => {
    if (!entries || restoreSel === undefined) return
    const path = restoreSel
    const scrollTop = restoreScrollTopRef.current
    restoreScrollTopRef.current = 0

    if (path && !entries.some(e => e.path === path)) return

    setRestoreSel(undefined)
    if (path) {
      setSelectedPath(path)
      requestAnimationFrame(() => {
        if (!entriesContainerRef.current) return
        const escaped = path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        const row = entriesContainerRef.current.querySelector<HTMLElement>(`[data-path="${escaped}"]`)
        row?.scrollIntoView({ block: 'nearest' })
      })
    }
    if (scrollTop > 0) {
      requestAnimationFrame(() => {
        const el = document.querySelector('.overflow-auto')
        if (el) el.scrollTop = scrollTop
      })
    }
  }, [entries, restoreSel])

  // ── Derived ────────────────────────────────────────────────────────────────
  const displayEntries = entries ? entries.filter(e => showHidden || !e.name.startsWith('.')) : []
  const fileCount = displayEntries.filter(e => !e.is_dir).length
  const folderCount = displayEntries.filter(e => e.is_dir).length
  const canGoUp = currentPath && currentPath !== "/" && currentPath.split('/').filter(Boolean).length > 0

  return (
    <div ref={rootRef} className="w-full h-full flex flex-col text-xs">
      <Toolbar
        currentPath={currentPath}
        loading={loading}
        historyIndex={historyIndex}
        historyLength={history.length}
        canGoUp={!!canGoUp}
        onBack={goBack}
        onForward={goForward}
        onUp={goUp}
        onHome={goHome}
        onRefresh={refresh}
      />

      <div className="shrink-0 min-h-0 flex-1 min-w-0 overflow-hidden">
        {loading && !entries ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="w-4 h-4 text-muted-foreground animate-spin" />
            <span className="ml-2 text-muted-foreground">Loading...</span>
          </div>
        ) : error ? (
          <div className="p-4 text-red-400">{error}</div>
        ) : entries ? (
          <div className="h-full overflow-auto explorer-scroll">
            <div
              ref={entriesContainerRef}
              data-entries-container
              tabIndex={-1}
              className="relative select-none min-w-full py-0.5 outline-none"
            >
              <div
                ref={indicatorRef}
                className="absolute left-0 rounded-r-sm pointer-events-none z-10"
                style={{ display: 'none', backgroundColor: 'var(--primary)', width: 3 }}
              />
              {inlineInput && (
                <InlineInputComponent
                  input={inlineInput}
                  onSubmit={submitInlineInput}
                  onCancel={cancelInlineInput}
                />
              )}
              <ColumnHeader colWidths={colWidths} onResize={startResize} />
              {displayEntries.length === 0 ? (
                <div className="p-4 text-muted-foreground text-center">Empty folder</div>
              ) : (
                displayEntries.map((entry) => (
                  <TreeNode
                    key={entry.path}
                    entry={entry}
                    depth={0}
                    isSelected={selectedPath === entry.path}
                    isMultiSelected={selectedPaths.has(entry.path)}
                    showHidden={showHidden}
                    treeKey={treeKey}
                    colWidths={colWidths}
                    onSelect={handleSelect}
                    onNavigate={handleNavigate}
                  />
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>

      <StatusBar
        selectMode={selectMode}
        showHidden={showHidden}
        notif={notif}
        selectedCount={selectedPaths.size}
        fileCount={fileCount}
        folderCount={folderCount}
      />
    </div>
  )
}

export function registerExplorerPane(): void {
  paneRegistry.register({
    kind: 'explorer',
    title: 'Explorer',
    icon: Folder,
    component: ExplorerPane,
    contextMenuActions: (paneUuid, targetPath) => {
      const hasSelection = targetPath !== undefined && targetPath !== null
      return [
        {
          label: 'Refresh', shortcut: 'r', action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'refresh' } }))
          }
        },
        ...(hasSelection ? [
          {
            label: 'Copy', shortcut: 'c', action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'copy', path: targetPath } }))
            }
          },
          {
            label: 'Cut', shortcut: 'x', action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'cut', path: targetPath } }))
            }
          },
        ] : []),
        {
          label: 'Paste', shortcut: 'p', action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'paste' } }))
          }
        },
        {
          label: 'New File', shortcut: 'n', action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'new-file' } }))
          }
        },
        ...(hasSelection ? [
          {
            label: 'Rename', shortcut: 'R', action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'rename', path: targetPath } }))
            }
          },
          {
            label: 'Delete', shortcut: 'd', danger: true, action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId: paneUuid, action: 'delete', path: targetPath } }))
            }
          },
        ] : []),
      ]
    },
  })
}
