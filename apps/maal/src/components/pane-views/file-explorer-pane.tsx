import { useState, useEffect, useCallback, useRef } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Loader2, ChevronRight, Home, RefreshCw, ArrowUp } from "lucide-react"
import {
  FolderIcon,
  FileIcon,
  DefaultFolderOpenedIcon,
} from "@react-symbols/icons/utils"
import { useTilingStore } from '@/store/tiling-store'

interface FileEntry {
  name: string
  path: string
  is_dir: boolean
  is_symlink: boolean
  size: number
  modified: number
}

interface ExplorerPaneProps {
  id: number
  isFocused: boolean
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function formatDate(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function EntryIcon({ entry, expanded }: { entry: FileEntry; expanded?: boolean }) {
  const size = 18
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
  selectedPath: string | null
  onSelect: (path: string, isDir: boolean) => void
  onNavigate: (path: string) => void
}

function TreeNode({
  entry,
  depth,
  selectedPath,
  onSelect,
  onNavigate,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isSelected = selectedPath === entry.path

  const handleChevronClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!entry.is_dir) return

    if (expanded) {
      setExpanded(false)
      return
    }

    setExpanded(true)

    if (children !== null) return

    setLoading(true)
    setError(null)
    try {
      const result = await invoke<FileEntry[]>("list_directory", {
        path: entry.path,
      })
      setChildren(sortEntries(result))
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  const handleRowClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    onSelect(entry.path, entry.is_dir)
  }

  const handleRowDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (entry.is_dir) {
      onNavigate(entry.path)
    } else {
      invoke("open_path", { path: entry.path }).catch(() => {})
    }
  }

  const indent = depth * 16

  return (
    <div>
      <div
        onClick={handleRowClick}
        onDoubleClick={handleRowDoubleClick}
        className={`flex items-center px-2 py-0.5 cursor-pointer hover:bg-sidebar-accent rounded-sm mx-1 my-0 transition-colors ${isSelected ? 'bg-sidebar-accent text-sidebar-accent-foreground' : ''}`}
        style={{ paddingLeft: `${4 + indent}px` }}
      >
        <span
          onClick={handleChevronClick}
          className="w-5 flex items-center justify-center shrink-0"
        >
          {entry.is_dir && (
            <ChevronRight
              className={`size-3 text-muted-foreground/50 transition-transform ${expanded ? 'rotate-90' : ''}`}
            />
          )}
        </span>
        <EntryIcon entry={entry} expanded={expanded} />
        <span className="flex-1 px-1 min-w-0 truncate">{entry.name}</span>
        <span className="w-20 text-right px-1 text-muted-foreground shrink-0 hidden md:block">
          {entry.is_dir ? '—' : formatFileSize(entry.size)}
        </span>
        <span className="w-36 text-right px-1 text-muted-foreground shrink-0 hidden lg:block">
          {entry.modified > 0 ? formatDate(entry.modified) : '—'}
        </span>
      </div>

      {entry.is_dir && expanded && (
        <div>
          {loading && (
            <div
              className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground"
              style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}
            >
              <Loader2 className="size-3 animate-spin" />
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
                .filter((e) => !e.name.startsWith("."))
                .map((child) => (
                  <TreeNode
                    key={child.path}
                    entry={child}
                    depth={depth + 1}
                    selectedPath={selectedPath}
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

export function ExplorerPane({ id, isFocused }: ExplorerPaneProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [currentPath, setCurrentPath] = useState<string | null>(null)
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)

  const focusPaneById = useTilingStore(s => s.focusPaneById)
  const handlePointerDown = useCallback(() => focusPaneById(id), [id, focusPaneById])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onPointerDown = () => handlePointerDown()
    el.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => el.removeEventListener('pointerdown', onPointerDown, { capture: true })
  }, [handlePointerDown])

  const loadDirectory = useCallback(async (path: string, addToHistory = true) => {
    setLoading(true)
    setError(null)
    try {
      const result = await invoke<FileEntry[]>("list_directory", { path })
      setEntries(sortEntries(result))
      setCurrentPath(path)
      setSelectedPath(null)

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
  }, [history, historyIndex])

  useEffect(() => {
    invoke<string>("home_dir")
      .then((home) => loadDirectory(home, true))
      .catch((e) => {
        setError(String(e))
        setLoading(false)
      })
  }, [])

  const handleSelect = useCallback((path: string, _isDir: boolean) => {
    setSelectedPath(path)
  }, [])

  const handleNavigate = useCallback((path: string) => {
    loadDirectory(path, true)
  }, [loadDirectory])

  const goUp = () => {
    if (!currentPath) return
    const parts = currentPath.split('/')
    if (parts.length <= 1) return
    parts.pop()
    const newPath = parts.join('/') || '/'
    loadDirectory(newPath)
  }

  const goBack = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1
      setHistoryIndex(newIndex)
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

  useEffect(() => {
    if (!isFocused) return
    rootRef.current?.focus?.({ preventScroll: true })
  }, [isFocused])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail.paneId !== id) return
      if (detail.action === 'refresh') {
        refresh()
      }
    }
    window.addEventListener('pane-action', handler)
    return () => window.removeEventListener('pane-action', handler)
  }, [id, refresh])

  return (
    <div ref={rootRef} className="w-full h-full flex flex-col bg-card text-xs overflow-hidden outline-none" tabIndex={-1}>
      <div className="flex items-center gap-1 p-2 border-b border-border shrink-0 min-w-0">
        <button
          onClick={goBack}
          disabled={historyIndex <= 0}
          className="p-1.5 hover:bg-sidebar-accent rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
          title="Back"
        >
          <ChevronRight className="size-4 rotate-180" />
        </button>
        <button
          onClick={goForward}
          disabled={historyIndex >= history.length - 1}
          className="p-1.5 hover:bg-sidebar-accent rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
          title="Forward"
        >
          <ChevronRight className="size-4" />
        </button>
        <button
          onClick={goUp}
          disabled={!currentPath || currentPath === "/" || (currentPath.split('/').filter(Boolean).length === 0)}
          className="p-1.5 hover:bg-sidebar-accent rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
          title="Go up"
        >
          <ArrowUp className="size-4" />
        </button>
        <button
          onClick={goHome}
          className="p-1.5 hover:bg-sidebar-accent rounded transition-colors shrink-0"
          title="Home"
        >
          <Home className="size-4" />
        </button>
        <button
          onClick={refresh}
          className="p-1.5 hover:bg-sidebar-accent rounded transition-colors shrink-0"
          title="Refresh"
        >
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <div className="flex-1 min-w-0 truncate text-xs px-2 py-1 bg-sidebar-accent/50 rounded border border-border ml-1">
          {currentPath || 'Loading...'}
        </div>
      </div>

      <div className="flex-1 overflow-auto min-h-0 min-w-0">
        {loading && !entries ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
            <span className="ml-2 text-muted-foreground">Loading...</span>
          </div>
        ) : error ? (
          <div className="p-4 text-red-400">{error}</div>
        ) : entries && entries.length === 0 ? (
          <div className="p-4 text-muted-foreground text-center">Empty folder</div>
        ) : entries ? (
          <div className="select-none min-w-full py-0.5">
            <div className="flex items-center px-2 py-1.5 text-muted-foreground border-b border-border sticky top-0 bg-card font-medium">
              <span className="w-5 shrink-0"></span>
              <span className="w-5 shrink-0"></span>
              <span className="flex-1 px-1 min-w-0 truncate">Name</span>
              <span className="w-20 text-right px-1 shrink-0 hidden md:block">Size</span>
              <span className="w-36 text-right px-1 shrink-0 hidden lg:block">Modified</span>
            </div>
            {entries
              .filter((e) => !e.name.startsWith("."))
              .map((entry) => (
                <TreeNode
                  key={entry.path}
                  entry={entry}
                  depth={0}
                  selectedPath={selectedPath}
                  onSelect={handleSelect}
                  onNavigate={handleNavigate}
                />
              ))}
          </div>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-border px-3 py-1.5 text-muted-foreground flex gap-4">
        <span className="shrink-0">{entries ? entries.filter(e => !e.is_dir).length : 0} files</span>
        <span className="shrink-0">{entries ? entries.filter(e => e.is_dir).length : 0} folders</span>
      </div>
    </div>
  )
}
