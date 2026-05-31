import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Loader2, ChevronRight, Home, RefreshCw, ArrowUp, Folder } from 'lucide-react'
import {
  FolderIcon,
  FileIcon,
  DefaultFolderOpenedIcon,
} from '@react-symbols/icons/utils'
import { usePane, paneRegistry, type PaneComponentProps } from '@maal/pane'

interface FileEntry {
  name: string
  path: string
  is_dir: boolean
  is_symlink: boolean
  size: number
  modified: number
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function formatDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function sortEntries(entries: FileEntry[]): FileEntry[] {
  const dirs = entries.filter(e => e.is_dir).sort((a, b) => a.name.localeCompare(b.name))
  const files = entries.filter(e => !e.is_dir).sort((a, b) => a.name.localeCompare(b.name))
  return [...dirs, ...files]
}

function EntryIcon({ entry, expanded }: { entry: FileEntry; expanded?: boolean }) {
  const size = 18
  if (entry.is_dir) {
    if (expanded) return <DefaultFolderOpenedIcon width={size} height={size} />
    return <FolderIcon folderName={entry.name} width={size} height={size} />
  }
  return <FileIcon fileName={entry.name} width={size} height={size} autoAssign />
}

interface TreeNodeProps {
  entry: FileEntry
  depth: number
  isSelected: boolean
  isMultiSelected: boolean
  showHidden: boolean
  treeKey: number
  onSelect: (path: string, isDir: boolean) => void
  onNavigate: (path: string) => void
}

function TreeNode({
  entry,
  depth,
  isSelected,
  isMultiSelected,
  showHidden,
  treeKey,
  onSelect,
  onNavigate,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadedTreeKey = useRef(treeKey)

  useEffect(() => {
    if (!expanded) return
    loadedTreeKey.current = treeKey
    setChildren(null)
    setLoading(true)
    setError(null)
    invoke<FileEntry[]>('plugin:explorer-pane|list_directory', { path: entry.path })
      .then((r) => setChildren(sortEntries(r)))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoading(false))
  }, [treeKey])

  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!entry.is_dir) return
    if (expanded) { setExpanded(false); return }
    setExpanded(true)
    if (loadedTreeKey.current === treeKey && children !== null) return
    loadedTreeKey.current = treeKey
    setLoading(true)
    setError(null)
    try {
      const r = await invoke<FileEntry[]>('plugin:explorer-pane|list_directory', { path: entry.path })
      setChildren(sortEntries(r))
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }

  const indent = depth * 16
  const rowStyle = { paddingLeft: `${4 + indent}px` }
  const rowCls = [
    'flex items-center px-2 py-0.5 cursor-pointer rounded-sm mx-1 my-0 transition-colors',
    entry.name.startsWith('.') ? 'opacity-50' : '',
    isMultiSelected ? 'bg-yellow-500/20' : isSelected ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60',
  ].join(' ')

  return (
    <div>
      <div
        data-path={entry.path}
        data-is-dir={entry.is_dir ? 'true' : undefined}
        data-selected={isSelected || undefined}
        onClick={(e) => { e.stopPropagation(); onSelect(entry.path, entry.is_dir) }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          if (entry.is_dir) onNavigate(entry.path)
          else invoke('plugin:explorer-pane|open_path', { path: entry.path }).catch(() => {})
        }}
        className={rowCls}
        style={rowStyle}
      >
        <span
          data-chevron
          onClick={toggle}
          className="w-5 flex items-center justify-center shrink-0"
        >
          {entry.is_dir && (
            <ChevronRight className={`size-3 text-muted-foreground/50 transition-transform ${expanded ? 'rotate-90' : ''}`} />
          )}
        </span>
        <EntryIcon entry={entry} expanded={expanded} />
        <span className="flex-1 px-1 min-w-0 truncate">{entry.name}</span>
        <span className="w-20 text-right px-1 text-muted-foreground shrink-0 hidden md:block">
          {entry.is_dir ? '\u2014' : formatFileSize(entry.size)}
        </span>
        <span className="w-36 text-right px-1 text-muted-foreground shrink-0 hidden lg:block">
          {entry.modified > 0 ? formatDate(entry.modified) : '\u2014'}
        </span>
      </div>
      {entry.is_dir && expanded && (
        <div>
          {loading && (
            <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground" style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}>
              <Loader2 className="size-3 animate-spin" /> loading...
            </div>
          )}
          {error && (
            <div className="py-0.5 text-xs text-red-400" style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}>{error}</div>
          )}
          {children && (
            <div>
              {children.filter(e => showHidden || !e.name.startsWith('.')).map(child => (
                <TreeNode key={child.path} entry={child} depth={depth + 1} isSelected={false} isMultiSelected={false} showHidden={showHidden} treeKey={treeKey} onSelect={onSelect} onNavigate={onNavigate} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function ExplorerPane({ id, isFocused }: PaneComponentProps) {
  const [currentPath, setCurrentPath] = useState<string | null>(null)
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [treeKey, setTreeKey] = useState(0)
  const [notif, setNotif] = useState<string | null>(null)
  const [inlineInput, setInlineInput] = useState<{ mode: 'create' } | { mode: 'rename'; path: string; name: string } | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLDivElement>(null)
  const notifTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ggTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingPath = useRef<string | null>(null)
  const savedScroll = useRef(0)
  const selectAnchor = useRef(-1)
  const selectBase = useRef(new Set<string>())

  const showNotif = useCallback((msg: string) => {
    setNotif(msg)
    if (notifTimer.current) clearTimeout(notifTimer.current)
    notifTimer.current = setTimeout(() => setNotif(null), 2500)
  }, [])

  const historyRef = useRef(history)
  historyRef.current = history
  const historyIdxRef = useRef(historyIndex)
  historyIdxRef.current = historyIndex

  const loadDirStable = useCallback((path: string, addToHistory = true) => {
    setLoading(true)
    setError(null)
    invoke<FileEntry[]>('plugin:explorer-pane|list_directory', { path }).then(result => {
      const sorted = sortEntries(result)
      setEntries(sorted)
      setCurrentPath(path)
      const pending = pendingPath.current
      pendingPath.current = null
      if (pending && sorted.some(e => e.path === pending)) {
        setSelectedPath(pending)
      } else if (sorted.length) {
        const first = showHidden ? sorted[0] : (sorted.find(e => !e.name.startsWith('.')) ?? sorted[0])
        setSelectedPath(first.path)
      } else {
        setSelectedPath(null)
      }
      if (addToHistory) {
        const curH = historyRef.current
        const curIdx = historyIdxRef.current
        const newH = curH.slice(0, curIdx + 1)
        if (newH[newH.length - 1] !== path) newH.push(path)
        setHistory(newH)
        setHistoryIndex(newH.length - 1)
      }
    }).catch((e: unknown) => {
      setError(String(e))
    }).finally(() => {
      setLoading(false)
    })
  }, [showHidden])

  useEffect(() => {
    invoke<string>('plugin:explorer-pane|home_dir')
      .then((home: string) => loadDirStable(home, true))
      .catch((e: unknown) => { setError(String(e)); setLoading(false) })
  }, [])

  useEffect(() => {
    if (currentPath) loadDirStable(currentPath, false)
  }, [showHidden])

  const goUp = useCallback(() => {
    if (!currentPath) return
    const parts = currentPath.split('/')
    if (parts.length <= 1) return
    parts.pop()
    pendingPath.current = currentPath
    loadDirStable(parts.join('/') || '/', true)
  }, [currentPath, loadDirStable])

  const goBack = useCallback(() => {
    if (historyIndex > 0) {
      const idx = historyIndex - 1
      setHistoryIndex(idx)
      pendingPath.current = currentPath
      loadDirStable(history[idx], false)
    }
  }, [historyIndex, history, currentPath, loadDirStable])

  const goForward = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const idx = historyIndex + 1
      setHistoryIndex(idx)
      loadDirStable(history[idx], false)
    }
  }, [historyIndex, history, loadDirStable])

  const refresh = useCallback(() => {
    if (currentPath) loadDirStable(currentPath, false)
  }, [currentPath, loadDirStable])

  const goHome = useCallback(() => {
    invoke<string>('plugin:explorer-pane|home_dir').then((home: string) => loadDirStable(home, true))
  }, [loadDirStable])

  const handleSelect = useCallback((path: string) => {
    setSelectedPath(path)
    setSelectedPaths(new Set())
  }, [])

  const handleNavigate = useCallback((path: string) => {
    pendingPath.current = selectedPath
    loadDirStable(path, true)
  }, [selectedPath, loadDirStable])

  const toggleSelect = useCallback(() => {
    setSelectedPaths(prev => {
      const p = selectedPath
      if (!p) return prev
      const next = new Set(prev)
      if (next.has(p)) next.delete(p)
      else next.add(p)
      return next
    })
  }, [selectedPath])

  useLayoutEffect(() => {
    if (!selectedPath || !rowsRef.current || !indicatorRef.current) return
    const escaped = selectedPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const row = rowsRef.current.querySelector<HTMLElement>(`[data-path="${escaped}"]`)
    if (!row) return
    indicatorRef.current.style.top = `${row.offsetTop}px`
    indicatorRef.current.style.height = `${row.offsetHeight}px`

    const sc = scrollRef.current
    if (sc) {
      const rowTop = row.offsetTop
      const rowBot = rowTop + row.offsetHeight
      const scTop = sc.scrollTop
      const scBot = scTop + sc.clientHeight
      if (rowTop < scTop) sc.scrollTop = rowTop - 4
      else if (rowBot > scBot) sc.scrollTop = rowBot - sc.clientHeight + 4
    }
  }, [selectedPath, entries])

  const deleteSelected = useCallback(async () => {
    const paths = selectedPaths.size > 0 ? Array.from(selectedPaths) : selectedPath ? [selectedPath] : []
    if (paths.length === 0) return
    let neighbor: string | null = null
    if (rowsRef.current && selectedPath) {
      const rows = rowsRef.current.querySelectorAll<HTMLElement>('[data-path]')
      const idx = Array.from(rows).findIndex(r => r.dataset.path === selectedPath)
      if (idx >= 0) neighbor = (rows[idx + 1] || rows[idx - 1])?.dataset.path ?? null
    }
    for (const p of paths) {
      try { await invoke('plugin:explorer-pane|delete_entry', { path: p }) }
      catch (e) { console.error('Delete failed:', e) }
    }
    setSelectedPaths(new Set())
    setSelectMode(false)
    showNotif(`Deleted ${paths.length} ${paths.length === 1 ? 'item' : 'items'}`)
    setTreeKey(k => k + 1)
    if (currentPath) {
      const sc = scrollRef.current
      if (sc) savedScroll.current = sc.scrollTop
      pendingPath.current = neighbor
      loadDirStable(currentPath, false)
    }
  }, [selectedPaths, selectedPath, showNotif, currentPath, loadDirStable])

  const startCreate = useCallback(() => { setInlineInput({ mode: 'create' }) }, [])
  const startRename = useCallback(() => {
    if (!selectedPath) return
    setInlineInput({ mode: 'rename', path: selectedPath, name: selectedPath.split('/').pop() || '' })
  }, [selectedPath])

  const submitInlineInput = useCallback(async (value: string) => {
    if (!inlineInput || !currentPath) return
    if (inlineInput.mode === 'create') {
      const isDir = value.endsWith('/')
      const clean = isDir ? value.slice(0, -1) : value
      if (!clean) { setInlineInput(null); return }
      const full = currentPath + '/' + clean
      try { await invoke('plugin:explorer-pane|create_entry', { path: full, isDir }) }
      catch (e) { console.error('Create failed:', e) }
      setTreeKey(k => k + 1)
      setRestoreSel(full)
      loadDirStable(currentPath, false)
    } else {
      const parent = inlineInput.path.substring(0, inlineInput.path.lastIndexOf('/'))
      const newPath = parent + '/' + value
      try { await invoke('plugin:explorer-pane|rename_entry', { oldPath: inlineInput.path, newPath }) }
      catch (e) { console.error('Rename failed:', e) }
      setTreeKey(k => k + 1)
      setRestoreSel(newPath)
      loadDirStable(currentPath, false)
    }
    setInlineInput(null)
  }, [inlineInput, currentPath, loadDirStable])

  const [restoreSel, setRestoreSel] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    if (!entries || restoreSel === undefined) return
    const path = restoreSel
    const saved = savedScroll.current
    savedScroll.current = 0
    if (path && !entries.some(e => e.path === path)) return
    setRestoreSel(undefined)
    if (path) setSelectedPath(path)
    if (saved > 0) {
      requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = saved })
    }
  }, [entries, restoreSel])

  const clipboardOp = useCallback(async (op: string, label: string) => {
    const paths = selectedPaths.size > 0 ? Array.from(selectedPaths) : selectedPath ? [selectedPath] : []
    if (!paths.length) return
    await invoke(op, { paths })
    showNotif(`${label} ${paths.length} ${paths.length === 1 ? 'item' : 'items'}`)
    setSelectMode(false)
  }, [selectedPaths, selectedPath, showNotif])

  const pasteOp = useCallback(async () => {
    if (!currentPath) return
    try {
      const msg = await invoke<string>('plugin:explorer-pane|paste_clipboard', { destDir: currentPath })
      showNotif(msg)
      setSelectMode(false)
      setSelectedPaths(new Set())
      setTreeKey(k => k + 1)
      loadDirStable(currentPath, false)
    } catch {}
  }, [currentPath, showNotif, loadDirStable])

  const undoOp = useCallback(async () => {
    try {
      const msg = await invoke<string>('plugin:explorer-pane|undo')
      showNotif(msg)
      setSelectMode(false)
      setSelectedPaths(new Set())
      setTreeKey(k => k + 1)
      if (currentPath) loadDirStable(currentPath, false)
    } catch {}
  }, [currentPath, showNotif, loadDirStable])

  const { rootRef } = usePane(
    id, isFocused,
    () => rowsRef.current?.focus(),
    (action) => { if (action === 'refresh' && currentPath) loadDirStable(currentPath, false) },
  )

  const onKeyRef = useRef<(e: KeyboardEvent) => void>(null!)

  onKeyRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    if (e.metaKey || e.altKey) return

    const container = rowsRef.current
    if (!container) return
    const rows = container.querySelectorAll<HTMLElement>('[data-path]')
    const curIdx = selectedPath ? Array.from(rows).findIndex(r => r.dataset.path === selectedPath) : -1

    const pick = (i: number) => {
      const idx = Math.max(0, Math.min(i, rows.length - 1))
      const path = rows[idx]?.dataset.path
      if (path) setSelectedPath(path)
    }
    const stop = () => { e.preventDefault(); e.stopPropagation() }

    if (e.ctrlKey) {
      if (e.key === 'd') { stop(); pick(curIdx + Math.ceil(rows.length / 2)); return }
      if (e.key === 'u') { stop(); pick(curIdx - Math.ceil(rows.length / 2)); return }
      return
    }

    switch (e.key) {
      case 'j':
        if (rows.length && selectMode && curIdx >= 0) {
          const next = curIdx + 1
          pick(next)
          const from = Math.min(selectAnchor.current, next)
          const to = Math.max(selectAnchor.current, next)
          setSelectedPaths(() => {
            const s = new Set(selectBase.current)
            for (let i = from; i <= to; i++) { const p = rows[i]?.dataset.path; if (p) s.add(p) }
            return s
          })
        } else if (rows.length) pick(curIdx + 1)
        break
      case 'k':
        if (rows.length && selectMode && curIdx >= 0) {
          const prev = curIdx - 1
          pick(prev)
          const from = Math.min(selectAnchor.current, prev)
          const to = Math.max(selectAnchor.current, prev)
          setSelectedPaths(() => {
            const s = new Set(selectBase.current)
            for (let i = from; i <= to; i++) { const p = rows[i]?.dataset.path; if (p) s.add(p) }
            return s
          })
        } else if (rows.length) pick(curIdx - 1)
        break
      case 'l':
      case 'Enter':
        if (curIdx >= 0) rows[curIdx].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
        break
      case 'h': goUp(); break
      case 'o': rows[curIdx]?.querySelector<HTMLElement>('[data-chevron]')?.click(); break
      case 'g':
        if (ggTimer.current) { clearTimeout(ggTimer.current); ggTimer.current = null; pick(0) }
        else ggTimer.current = setTimeout(() => { ggTimer.current = null }, 400)
        break
      case 'G': pick(rows.length - 1); break
      case 'H': goBack(); break
      case 'L': goForward(); break
      case 'r': if (currentPath) loadDirStable(currentPath, false); break
      case '~': goHome(); break
      case '-':
      case '_': goUp(); break
      case ' ':
      case 'v': if (rows.length) toggleSelect(); break
      case 'V':
        if (curIdx >= 0) {
          selectAnchor.current = curIdx
          selectBase.current = new Set(selectedPaths)
          const cp = rows[curIdx]?.dataset.path
          if (cp) selectBase.current.add(cp)
          setSelectMode(true)
          setSelectedPaths(new Set(selectBase.current))
        }
        break
      case 'Escape':
        if (selectMode) setSelectMode(false)
        else setSelectedPaths(new Set())
        break
      case '.': setShowHidden(p => !p); break
      case 'd': deleteSelected(); break
      case 'n': startCreate(); break
      case 'R': startRename(); break
      case 'c': clipboardOp('plugin:explorer-pane|copy_to_clipboard', 'Copied'); break
      case 'x': clipboardOp('plugin:explorer-pane|cut_to_clipboard', 'Cut'); break
      case 'p': pasteOp(); break
      case 'u': undoOp(); break
      default: return
    }
    stop()
  }

  useEffect(() => {
    if (!isFocused) return
    const handler = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener('keydown', handler, { capture: true })
    return () => window.removeEventListener('keydown', handler, { capture: true })
  }, [isFocused])

  const displayEntries = entries ? entries.filter(e => showHidden || !e.name.startsWith('.')) : []
  const fileCount = entries ? entries.filter(e => !e.is_dir && (showHidden || !e.name.startsWith('.'))).length : 0
  const folderCount = entries ? entries.filter(e => e.is_dir && (showHidden || !e.name.startsWith('.'))).length : 0

  return (
    <div ref={rootRef} className="relative w-full h-full flex flex-col text-xs">
      <div className="flex items-center gap-1 p-2 border-b border-border shrink-0 min-w-0">
        <button onClick={goBack} disabled={historyIndex <= 0} className="p-1.5 hover:bg-sidebar-accent rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0" title="Back">
          <ChevronRight className="size-4 rotate-180" />
        </button>
        <button onClick={goForward} disabled={historyIndex >= history.length - 1} className="p-1.5 hover:bg-sidebar-accent rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0" title="Forward">
          <ChevronRight className="size-4" />
        </button>
        <button onClick={goUp} disabled={!currentPath || currentPath === '/' || (currentPath.split('/').filter(Boolean).length === 0)} className="p-1.5 hover:bg-sidebar-accent rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0" title="Go up">
          <ArrowUp className="size-4" />
        </button>
        <button onClick={goHome} className="p-1.5 hover:bg-sidebar-accent rounded transition-colors shrink-0" title="Home">
          <Home className="size-4" />
        </button>
        <button onClick={refresh} className="p-1.5 hover:bg-sidebar-accent rounded transition-colors shrink-0" title="Refresh">
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <div className="flex-1 min-w-0 truncate text-xs px-2 py-1 bg-sidebar-accent/50 rounded border border-border ml-1">
          {currentPath || 'Loading...'}
        </div>
      </div>

      <div className="flex items-center px-2 py-1.5 text-muted-foreground border-b border-border shrink-0 font-medium">
        <span className="w-5 shrink-0" />
        <span className="w-5 shrink-0" />
        <span className="flex-1 px-1 min-w-0 truncate">Name</span>
        <span className="w-20 text-right px-1 shrink-0 hidden md:block">Size</span>
        <span className="w-36 text-right px-1 shrink-0 hidden lg:block">Modified</span>
      </div>

      <div ref={scrollRef} className="overflow-y-auto scrollbar-none min-h-0 flex-1 min-w-0">
        {loading && !entries ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
            <span className="ml-2 text-muted-foreground">Loading...</span>
          </div>
        ) : error ? (
          <div className="p-4 text-red-400">{error}</div>
        ) : entries ? (
          <div ref={rowsRef} data-entries-container tabIndex={-1} className="select-none min-w-full py-0.5 outline-none relative">
            <div ref={indicatorRef} className={`absolute left-0 w-[3px] bg-primary rounded-r-sm pointer-events-none z-10 transition-[top,height] duration-75 ${selectedPath ? '' : 'hidden'}`} />
            {inlineInput && (
              <div className="sticky top-0 z-10 flex items-center gap-1 px-3 py-1.5 mx-1 border border-border rounded-sm bg-card shadow-md mb-1">
                <span className="text-muted-foreground shrink-0 w-4 text-center">
                  {inlineInput.mode === 'create' ? '+' : '\u2192'}
                </span>
                <input
                  autoFocus
                  autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck="false"
                  className="flex-1 bg-transparent outline-none text-xs min-w-0"
                  placeholder={inlineInput.mode === 'create' ? 'name (end with / for folder)...' : 'rename...'}
                  defaultValue={inlineInput.mode === 'rename' ? inlineInput.name : ''}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitInlineInput((e.target as HTMLInputElement).value)
                    else if (e.key === 'Escape') setInlineInput(null)
                    e.stopPropagation()
                  }}
                  onBlur={() => setInlineInput(null)}
                />
              </div>
            )}
            {displayEntries.length === 0 ? (
              <div className="p-4 text-muted-foreground text-center">Empty folder</div>
            ) : (
              displayEntries.map(entry => (
                <TreeNode
                  key={entry.path}
                  entry={entry}
                  depth={0}
                  isSelected={selectedPath === entry.path}
                  isMultiSelected={selectedPaths.has(entry.path)}
                  showHidden={showHidden}
                  treeKey={treeKey}
                  onSelect={handleSelect}
                  onNavigate={handleNavigate}
                />
              ))
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground">No files</div>
        )}
      </div>

      <div className="shrink-0 border-t border-border px-3 py-1.5 text-muted-foreground flex items-center gap-4">
        <span className="shrink-0 font-medium text-foreground/70">{selectMode ? 'SELECT' : 'NORMAL'}</span>
        {showHidden && <span className="shrink-0 text-foreground/50">.</span>}
        {notif ? (
          <span className="shrink-0 animate-in fade-in slide-in-from-left-1 duration-200 text-foreground">{notif}</span>
        ) : selectedPaths.size > 0 ? (
          <span className="shrink-0">{selectedPaths.size} selected</span>
        ) : (
          <>
            <span className="shrink-0">{fileCount} files</span>
            <span className="shrink-0">{folderCount} folders</span>
          </>
        )}
      </div>
    </div>
  )
}

export function registerExplorerPane(): void {
  paneRegistry.register({
    kind: 'explorer',
    title: 'Explorer',
    icon: Folder,
    component: ExplorerPane,
    contextMenuActions: (paneId) => [
      { label: 'Refresh', action: () => {
        window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'refresh' } }))
      }},
    ],
  })
}
