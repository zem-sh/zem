import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Loader2, ChevronRight, Home, RefreshCw, ArrowUp, Folder } from 'lucide-react'
import {
  FolderIcon,
  FileIcon,
  DefaultFolderOpenedIcon,
} from '@react-symbols/icons/utils'
import { usePane, paneRegistry, type PaneComponentProps } from '@maal/pane'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import './index.css'

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Global store for selected paths (used by context menu)
const selectedPathStore = new Map<string, string | null>()
const selectedPathListeners = new Map<string, () => void>()

export function getSelectedPath(paneUuid: string): string | null {
  return selectedPathStore.get(paneUuid) ?? null
}

export function onSelectedPathChange(paneUuid: string, callback: () => void): () => void {
  selectedPathListeners.set(paneUuid, callback)
  return () => selectedPathListeners.delete(paneUuid)
}

interface FileEntry {
  name: string
  path: string
  is_dir: boolean
  is_symlink: boolean
  size: number
  modified: number
  permissions?: string
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function formatRelativeTime(timestamp: number): string {
  if (timestamp === 0) return '\u2014'
  const now = Math.floor(Date.now() / 1000)
  const diff = now - timestamp

  if (diff < 0) return 'just now'
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`
  if (diff < 2592000) return `${Math.floor(diff / 604800)}w ago`
  return new Date(timestamp * 1000).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function EntryIcon({ entry, expanded }: { entry: FileEntry; expanded?: boolean }) {
  const size = 14
  if (entry.is_dir) {
    if (expanded) {
      return <DefaultFolderOpenedIcon width={size} height={size} />
    }
    return <FolderIcon folderName={entry.name} width={size} height={size} />
  }
  return <FileIcon fileName={entry.name} width={size} height={size} autoAssign />
}

function sortEntries(entries: FileEntry[]): FileEntry[] {
  const dirs = entries.filter(e => e.is_dir)
  const files = entries.filter(e => !e.is_dir)
  dirs.sort((a, b) => a.name.localeCompare(b.name))
  files.sort((a, b) => a.name.localeCompare(b.name))
  return [...dirs, ...files]
}

interface TreeNodeProps {
  entry: FileEntry
  depth: number
  isSelected: boolean
  isMultiSelected: boolean
  showHidden: boolean
  treeKey: number
  colWidths: { name: number; size: number; perms: number; modified: number }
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
  colWidths,
  onSelect,
  onNavigate,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const treeKeyRef = useRef(treeKey)

  useEffect(() => {
    if (!expanded) return
    treeKeyRef.current = treeKey
    setChildren(null)
    setLoading(true)
    setError(null)
    invoke<FileEntry[]>("list_directory", { path: entry.path })
      .then((result) => setChildren(sortEntries(result)))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false))
  }, [treeKey])

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    onSelect(entry.path, entry.is_dir)
    if (entry.is_dir) {
      onNavigate(entry.path)
    } else {
      invoke("open_path", { path: entry.path }).catch(() => { })
    }
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    onSelect(entry.path, entry.is_dir)
  }

  const handleChevronClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!entry.is_dir) return
    onSelect(entry.path, entry.is_dir)
    if (expanded) {
      setExpanded(false)
    } else {
      setExpanded(true)
      if (treeKeyRef.current === treeKey && children !== null) return
      treeKeyRef.current = treeKey
      setLoading(true)
      setError(null)
      invoke<FileEntry[]>("list_directory", { path: entry.path })
        .then((result) => setChildren(sortEntries(result)))
        .catch((e) => setError(String(e)))
        .finally(() => setLoading(false))
    }
  }

  const indent = depth * 16
  const isHidden = entry.name.startsWith('.')

  return (
    <div>
      <div
        data-path={entry.path}
        data-is-dir={entry.is_dir ? 'true' : undefined}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className={cn(
          'flex items-center py-2 pr-2 pl-1 cursor-pointer rounded mx-1 transition-colors duration-150',
          isHidden && 'opacity-50'
        )}
        style={{ paddingLeft: `${4 + indent}px`, backgroundColor: isMultiSelected ? 'rgba(0,180,255,0.07)' : "" }}
        onMouseEnter={(e) => {
          if (!isMultiSelected && !isSelected) {
            e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--sidebar-accent) 60%, transparent)'
          }
        }}
        onMouseLeave={(e) => {
          if (!isMultiSelected && !isSelected) {
            e.currentTarget.style.backgroundColor = 'transparent'
          }
        }}
      >
        <span
          data-chevron
          onClick={handleChevronClick}
          className="pr-2 flex items-center justify-center shrink-0"
        >
          {entry.is_dir && (
            <ChevronRight
              className={cn(
                'size-4 text-muted-foreground opacity-50 transition-transform duration-150',
                expanded && 'rotate-90'
              )}
            />
          )}
        </span>
        <EntryIcon entry={entry} expanded={expanded} />
        <span className="flex-1 px-2 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{entry.name}</span>
        <span className="text-right pl-1 pr-1 text-muted-foreground shrink-0" style={{ width: colWidths.size }}>
          {entry.is_dir ? '\u2014' : formatFileSize(entry.size)}
        </span>
        <span className="text-right pl-1 pr-1 text-muted-foreground shrink-0 whitespace-nowrap" style={{ width: colWidths.perms }}>
          {entry.permissions || '\u2014'}
        </span>
        <span className="text-right pl-1 pr-1 text-muted-foreground shrink-0" style={{ width: colWidths.modified }}>
          {entry.modified > 0 ? formatRelativeTime(entry.modified) : '\u2014'}
        </span>
      </div>

      {entry.is_dir && expanded && (
        <div>
          {loading && (
            <div
              className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground"
              style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}
            >
              <Loader2 className="w-3 h-3 animate-spin" />
              loading...
            </div>
          )}
          {error && (
            <div
              className="py-0.5 text-xs text-red-400"
              style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}
            >
              {error}
            </div>
          )}
          {children && (
            <div>
              {children
                .filter((e) => showHidden || !e.name.startsWith("."))
                .map((child) => (
                  <TreeNode
                    key={child.path}
                    entry={child}
                    depth={depth + 1}
                    isSelected={false}
                    isMultiSelected={false}
                    showHidden={showHidden}
                    treeKey={treeKey}
                    colWidths={colWidths}
                    onSelect={onSelect}
                    onNavigate={onNavigate}
                  />
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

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
  const selectAnchorRef = useRef(-1)
  const selectModeRef = useRef(false)
  selectModeRef.current = selectMode
  const selectBaseRef = useRef(new Set<string>())
  const [showHidden, setShowHidden] = useState(false)
  const [treeKey, setTreeKey] = useState(0)
  const [notif, setNotif] = useState<string | null>(null)

  const setSelectedPath = useCallback((path: string | null) => {
    _setSelectedPath(path)
    selectedPathStore.set(paneUuid, path)
    selectedPathListeners.get(paneUuid)?.()
  }, [paneUuid])
  const notifTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Column widths for resizable columns
  const [colWidths, setColWidths] = useState({ name: 0, size: 80, perms: 100, modified: 120 })
  const resizingRef = useRef<{ col: string; startX: number; startWidth: number } | null>(null)

  const startResize = (col: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = colWidths[col as keyof typeof colWidths]
    resizingRef.current = { col, startX, startWidth }

    const onMouseMove = (me: MouseEvent) => {
      if (!resizingRef.current) return
      const diff = me.clientX - resizingRef.current.startX
      const newWidth = Math.max(40, resizingRef.current.startWidth - diff)
      setColWidths(prev => ({ ...prev, [resizingRef.current!.col]: newWidth }))
    }

    const onMouseUp = () => {
      resizingRef.current = null
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const showNotif = (msg: string) => {
    setNotif(msg)
    if (notifTimer.current) clearTimeout(notifTimer.current)
    notifTimer.current = setTimeout(() => setNotif(null), 2500)
  }

  const exitSelectMode = () => {
    setSelectMode(false)
    selectModeRef.current = false
  }

  const [inlineInput, setInlineInput] = useState<{ mode: 'create' } | { mode: 'rename'; path: string; name: string } | null>(null)

  const { rootRef } = usePane(
    paneUuid,
    isFocused,
    () => entriesContainerRef.current?.focus(),
    (action, path) => {
      if (action === 'refresh' && currentPath) {
        loadDirectory(currentPath, false)
      } else if (action === 'copy' && path) {
        invoke("copy_to_clipboard", { paths: [path] }).then(() => showNotif("Copied"))
      } else if (action === 'cut' && path) {
        invoke("cut_to_clipboard", { paths: [path] }).then(() => showNotif("Cut"))
      } else if (action === 'paste' && currentPath) {
        invoke<string>("paste_clipboard", { destDir: currentPath }).then((msg) => {
          showNotif(msg)
          setTreeKey(k => k + 1)
          loadDirectory(currentPath, false)
        })
      } else if (action === 'delete' && path) {
        invoke("delete_entry", { path }).then(() => {
          showNotif("Deleted")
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

  const loadDirectory = async (path: string, addToHistory = true) => {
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
  }

  useEffect(() => {
    invoke<string>("home_dir")
      .then((home) => loadDirectory(home, true))
      .catch((e) => {
        setError(String(e))
        setLoading(false)
      })
  }, [])

  const handleSelect = (path: string, _isDir: boolean) => {
    setSelectedPath(path)
    setSelectedPaths(new Set())
  }

  const handleNavigate = (path: string) => {
    loadDirectory(path, true)
  }

  const goUp = () => {
    if (!currentPath) return
    const parts = currentPath.split('/')
    if (parts.length <= 1) return
    parts.pop()
    const newPath = parts.join('/') || '/'
    pendingPathRef.current = currentPath
    loadDirectory(newPath)
  }

  const goBack = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1
      setHistoryIndex(newIndex)
      pendingPathRef.current = currentPath
      loadDirectory(history[newIndex], false)
    }
  }

  const goForward = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1
      setHistoryIndex(newIndex)
      loadDirectory(history[newIndex], false)
    }
  }

  const refresh = () => {
    if (currentPath) {
      loadDirectory(currentPath, false)
    }
  }

  const goHome = () => {
    invoke<string>("home_dir").then((home) => loadDirectory(home))
  }

  const [restoreSel, setRestoreSel] = useState<string | null | undefined>(undefined)

  const loadDirectoryRef = useRef(loadDirectory)
  loadDirectoryRef.current = loadDirectory

  const deleteSelectedRef = useRef<() => Promise<void>>(async () => { })

  const toggleSelect = useCallback(() => {
    const path = selectedPathRef.current
    if (!path) return
    setSelectedPaths(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  useEffect(() => {
    if (currentPath) loadDirectory(currentPath, false)
  }, [showHidden])

  const startCreate = useCallback(() => {
    setInlineInput({ mode: 'create' })
  }, [])

  const startRename = useCallback(() => {
    const path = selectedPathRef.current
    if (!path) return
    const name = path.split('/').pop() || ''
    setInlineInput({ mode: 'rename', path, name })
  }, [])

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

  const cancelInlineInput = () => {
    setInlineInput(null)
  }

  const inlineInputRef = useRef(inlineInput)
  inlineInputRef.current = inlineInput

  const selectedPathRef = useRef(selectedPath)
  selectedPathRef.current = selectedPath
  const selectedPathsRef = useRef<Set<string>>(selectedPaths)
  selectedPathsRef.current = selectedPaths
  const currentPathRef = useRef(currentPath)
  currentPathRef.current = currentPath
  const entriesContainerRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLDivElement>(null)
  const ggTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(null!)

  onKeyRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    if (e.metaKey) return

    const container = rootRef.current?.querySelector<HTMLElement>('[data-entries-container]')
    if (!container) return

    const selPath = selectedPathRef.current
    const rows = container.querySelectorAll<HTMLElement>('[data-path]')

    let curIndex = -1
    if (selPath) {
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].dataset.path === selPath) { curIndex = i; break }
      }
    }

    const pick = (index: number) => {
      if (!rows.length) return
      const i = Math.max(0, Math.min(index, rows.length - 1))
      const path = rows[i]?.dataset.path
      if (path) {
        setSelectedPath(path)
      }
    }

    if (e.ctrlKey) {
      if (e.key === 'd') { e.preventDefault(); e.stopPropagation(); if (rows.length) pick(curIndex + Math.ceil(rows.length / 2)); return }
      if (e.key === 'u') { e.preventDefault(); e.stopPropagation(); if (rows.length) pick(curIndex - Math.ceil(rows.length / 2)); return }
      return
    }
    if (e.altKey) return

    let handled = false

    switch (e.key) {
      case 'j':
        if (rows.length) {
          const next = curIndex + 1
          if (selectModeRef.current && curIndex >= 0) {
            pick(next)
            const from = Math.min(selectAnchorRef.current, next)
            const to = Math.max(selectAnchorRef.current, next)
            setSelectedPaths(() => {
              const nextSet = new Set(selectBaseRef.current)
              for (let i = from; i <= to; i++) {
                const p = rows[i]?.dataset.path
                if (p) nextSet.add(p)
              }
              return nextSet
            })
          } else {
            pick(next)
          }
        }
        handled = true
        break
      case 'k':
        if (rows.length) {
          const prevIdx = curIndex - 1
          if (selectModeRef.current && curIndex >= 0) {
            pick(prevIdx)
            const from = Math.min(selectAnchorRef.current, prevIdx)
            const to = Math.max(selectAnchorRef.current, prevIdx)
            setSelectedPaths(() => {
              const nextSet = new Set(selectBaseRef.current)
              for (let i = from; i <= to; i++) {
                const p = rows[i]?.dataset.path
                if (p) nextSet.add(p)
              }
              return nextSet
            })
          } else {
            pick(prevIdx)
          }
        }
        handled = true
        break
      case 'l':
      case 'Enter':
        if (rows.length && curIndex >= 0) {
          rows[curIndex].click()
        }
        handled = true
        break
      case 'h':
        goUp()
        handled = true
        break
      case 'o':
        if (rows.length && curIndex >= 0) {
          rows[curIndex].querySelector<HTMLElement>('[data-chevron]')?.click()
        }
        handled = true
        break
      case 'g':
        if (rows.length) {
          if (ggTimerRef.current) {
            clearTimeout(ggTimerRef.current)
            ggTimerRef.current = null
            pick(0)
          } else {
            ggTimerRef.current = setTimeout(() => { ggTimerRef.current = null }, 400)
          }
        }
        handled = true
        break
      case 'G':
        if (rows.length) pick(rows.length - 1)
        handled = true
        break
      case 'H':
        goBack()
        handled = true
        break
      case 'L':
        goForward()
        handled = true
        break
      case 'r':
        if (currentPathRef.current) loadDirectory(currentPathRef.current, false)
        handled = true
        break
      case '~':
        goHome()
        handled = true
        break
      case '-':
      case '_':
        goUp()
        handled = true
        break
      case ' ':
      case 'v':
        if (rows.length) toggleSelect()
        handled = true
        break
      case 'V':
        if (rows.length && curIndex >= 0) {
          selectAnchorRef.current = curIndex
          selectBaseRef.current = new Set(selectedPaths)
          const curPath = rows[curIndex]?.dataset.path
          if (curPath) selectBaseRef.current.add(curPath)
          setSelectMode(true)
          selectModeRef.current = true
          setSelectedPaths(new Set(selectBaseRef.current))
        }
        handled = true
        break
      case 'Escape':
        if (selectModeRef.current) {
          exitSelectMode()
        } else {
          setSelectedPaths(new Set())
        }
        handled = true
        break
      case '.':
        setShowHidden(prev => !prev)
        handled = true
        break
      case 'd':
        deleteSelectedRef.current()
        handled = true
        break
      case 'n':
        startCreate()
        handled = true
        break
      case 'R':
        startRename()
        handled = true
        break
      case 'c':
        {
          const paths = selectedPathsRef.current.size > 0
            ? Array.from(selectedPathsRef.current)
            : selectedPathRef.current ? [selectedPathRef.current] : []
          if (paths.length) {
            invoke("copy_to_clipboard", { paths })
            const itemLabel = paths.length === 1 ? 'item' : 'items'
            showNotif(`Copied ${paths.length} ${itemLabel}`)
          }
        }
        exitSelectMode()
        handled = true
        break
      case 'x':
        {
          const paths = selectedPathsRef.current.size > 0
            ? Array.from(selectedPathsRef.current)
            : selectedPathRef.current ? [selectedPathRef.current] : []
          if (paths.length) {
            invoke("cut_to_clipboard", { paths })
            const itemLabel = paths.length === 1 ? 'item' : 'items'
            showNotif(`Cut ${paths.length} ${itemLabel}`)
          }
        }
        exitSelectMode()
        handled = true
        break
      case 'p':
        if (currentPathRef.current) {
          const dest = currentPathRef.current
          invoke("paste_clipboard", { destDir: dest })
            .then((msg: unknown) => {
              showNotif(msg as string)
              exitSelectMode()
              setSelectedPaths(new Set())
              setTreeKey(k => k + 1)
              if (currentPathRef.current) loadDirectoryRef.current(currentPathRef.current, false)
            })
        }
        handled = true
        break
      case 'u':
        invoke("undo")
          .then((msg: unknown) => {
            showNotif(msg as string)
            exitSelectMode()
            setSelectedPaths(new Set())
            setTreeKey(k => k + 1)
            if (currentPathRef.current) loadDirectoryRef.current(currentPathRef.current, false)
          })
        handled = true
        break
    }

    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  useEffect(() => {
    if (!isFocused) return
    const handler = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener('keydown', handler, { capture: true })
    return () => window.removeEventListener('keydown', handler, { capture: true })
  }, [isFocused])

  useEffect(() => {
    return () => {
      if (ggTimerRef.current) clearTimeout(ggTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    const el = indicatorRef.current
    if (!el) return
    if (!selectedPath) { el.style.display = 'none'; return }
    const container = entriesContainerRef.current
    if (!container) { el.style.display = 'none'; return }
    const escaped = selectedPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const row = container.querySelector<HTMLElement>(`[data-path="${escaped}"]`)
    if (!row) { el.style.display = 'none'; return }
    el.style.display = 'block'
    el.style.top = `${row.offsetTop}px`
    el.style.height = `${row.offsetHeight}px`
    row.scrollIntoView({ block: 'nearest' })
  }, [selectedPath, selectedPaths, entries])

  const restoreSelRef = useRef(restoreSel)
  restoreSelRef.current = restoreSel
  const restoreScrollTopRef = useRef(0)
  const pendingPathRef = useRef<string | null>(null)

  const deleteSelected = async () => {
    const paths = selectedPathsRef.current.size > 0
      ? Array.from(selectedPathsRef.current)
      : selectedPathRef.current ? [selectedPathRef.current] : []
    if (paths.length === 0) return

    const container = entriesContainerRef.current
    let neighborPath: string | null = null
    if (container && selectedPathRef.current) {
      const rows = container.querySelectorAll<HTMLElement>('[data-path]')
      const curIdx = Array.from(rows).findIndex(r => r.dataset.path === selectedPathRef.current)
      if (curIdx >= 0) {
        const neighbor = rows[curIdx + 1] || rows[curIdx - 1]
        if (neighbor) neighborPath = neighbor.dataset.path ?? null
      }
    }
    for (const p of paths) {
      try { await invoke("delete_entry", { path: p }) }
      catch (e) { console.error('Delete failed:', e) }
    }
    setSelectedPaths(new Set())
    exitSelectMode()
    const itemLabel = paths.length === 1 ? 'item' : 'items'
    showNotif(`Deleted ${paths.length} ${itemLabel}`)
    setTreeKey(k => k + 1)
    if (currentPathRef.current) {
      const scrollEl = rootRef.current?.querySelector('.overflow-auto')
      if (scrollEl) restoreScrollTopRef.current = scrollEl.scrollTop
      pendingPathRef.current = neighborPath
      loadDirectoryRef.current(currentPathRef.current, false)
    }
  }
  deleteSelectedRef.current = deleteSelected

  useEffect(() => {
    if (!entries || restoreSel === undefined) return
    const path = restoreSel
    const scrollTop = restoreScrollTopRef.current
    restoreScrollTopRef.current = 0

    if (path && !entries.some(e => e.path === path)) {
      return
    }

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
        const el = rootRef.current?.querySelector('.overflow-auto')
        if (el) el.scrollTop = scrollTop
      })
    }
  }, [entries, restoreSel])

  const displayEntries = entries ? entries.filter(e => showHidden || !e.name.startsWith('.')) : []
  const fileCount = displayEntries.filter(e => !e.is_dir).length
  const folderCount = displayEntries.filter(e => e.is_dir).length

  return (
    <div ref={rootRef} className="w-full h-full flex flex-col text-xs">
      {/* Toolbar */}
      <div className="flex items-center gap-1 p-2 border-b border-border shrink-0 min-w-0">
        <button
          onClick={goBack}
          disabled={historyIndex <= 0}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none disabled:opacity-30"
          title="Back"
        >
          <ChevronRight className="w-4 h-4 rotate-180" />
        </button>
        <button
          onClick={goForward}
          disabled={historyIndex >= history.length - 1}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none disabled:opacity-30"
          title="Forward"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          onClick={goUp}
          disabled={!currentPath || currentPath === "/" || (currentPath.split('/').filter(Boolean).length === 0)}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none disabled:opacity-30"
          title="Go up"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        <button
          onClick={goHome}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none"
          title="Home"
        >
          <Home className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs py-1 px-2 bg-sidebar-accent/50 rounded border border-border ml-1">
          {currentPath || 'Loading...'}
        </div>
        <button
          onClick={refresh}
          className="p-1.5 rounded cursor-pointer shrink-0 bg-transparent border-none"
          title="Refresh"
        >
          <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
        </button>
      </div>

      {/* File list */}
      <div className="overflow-auto shrink-0 min-h-0 flex-1 min-w-0 explorer-scroll">
        {loading && !entries ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="w-4 h-4 text-muted-foreground animate-spin" />
            <span className="ml-2 text-muted-foreground">Loading...</span>
          </div>
        ) : error ? (
          <div className="p-4 text-red-400">{error}</div>
        ) : entries ? (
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
              <div className="sticky top-0 z-10 flex items-center gap-1 py-1.5 px-3 mx-1 border border-border rounded bg-card shadow-sm">
                <span className="text-muted-foreground shrink-0 w-4 text-center">
                  {inlineInput.mode === 'create' ? '+' : '\u2192'}
                </span>
                <input
                  autoFocus
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck="false"
                  className="flex-1 bg-transparent outline-none text-xs min-w-0 border-none"
                  placeholder={
                    inlineInput.mode === 'create'
                      ? 'name (end with / for folder)...'
                      : 'rename...'
                  }
                  defaultValue={inlineInput.mode === 'rename' ? inlineInput.name : ''}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      submitInlineInput((e.target as HTMLInputElement).value)
                    } else if (e.key === 'Escape') {
                      cancelInlineInput()
                    }
                    e.stopPropagation()
                  }}
                  onBlur={() => cancelInlineInput()}
                />
              </div>
            )}
            <div className="flex items-center py-1.5 px-2 text-muted-foreground border-b border-border sticky top-0 bg-sidebar-accent font-medium">
              <span className="w-5 shrink-0"></span>
              <span className="w-5 shrink-0"></span>
              <span className="flex-1 min-w-[80px] pl-1 pr-2 overflow-hidden text-ellipsis whitespace-nowrap">Name</span>
              <div className="relative shrink-0">
                <span className="text-right pr-2 block" style={{ width: colWidths.size }}>Size</span>
                <span
                  onMouseDown={(e) => startResize('size', e)}
                  className="absolute left-[-4px] top-[-8px] bottom-[-8px] w-2 cursor-col-resize z-10"
                />
              </div>
              <div className="relative shrink-0">
                <span className="text-right pr-2 whitespace-nowrap block" style={{ width: colWidths.perms }}>Perms</span>
                <span
                  onMouseDown={(e) => startResize('perms', e)}
                  className="absolute left-[-4px] top-[-8px] bottom-[-8px] w-[3px] cursor-col-resize z-10"
                />
              </div>
              <div className="relative shrink-0">
                <span className="text-right pr-1 block" style={{ width: colWidths.modified }}>Modified</span>
                <span
                  onMouseDown={(e) => startResize('modified', e)}
                  className="absolute left-[-4px] top-[-8px] bottom-[-8px] w-2 cursor-col-resize z-10"
                />
              </div>
            </div>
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
        ) : null}
      </div>

      {/* Status bar */}
      <div className="shrink-0 border-t border-border py-1.5 px-3 text-muted-foreground flex items-center gap-4">
        <span className="shrink-0 font-medium text-foreground/70">{selectMode ? 'SELECT' : 'NORMAL'}</span>
        {showHidden && <span className="shrink-0 text-foreground/50">.</span>}
        {notif ? (
          <span className="shrink-0 text-foreground">{notif}</span>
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
