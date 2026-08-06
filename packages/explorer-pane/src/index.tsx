import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { Spinner } from '@mynaui/icons-react'
import { usePane, paneMetaRegistry, type PaneComponentProps } from '@zem/pane'

// Self-inject CSS so styles travel with the pane regardless of how it's loaded
import styles from './styles.css?inline'
if (typeof document !== 'undefined' && !document.querySelector('[data-pane-css="explorer"]')) {
  const s = document.createElement('style'); s.textContent = styles; s.setAttribute('data-pane-css', 'explorer'); document.head.appendChild(s)
}

// Access the shared paneRegistry via the global bridge
const paneRegistry = (window as any).__zemPaneRegistry
import type { FileEntry, InlineInput, RemoteConnectionConfig, ExplorerPersistedState } from './types'

const REMOTE_TYPE_LABEL: Record<string, string> = {
  local: 'Local',
  sftp: 'SFTP',
  s3: 'S3',
}
import { sortEntries } from './utils'
import { setSelectedPath as storeSetSelectedPath } from './store'
import { Toolbar } from './components/toolbar'
import { ColumnHeader } from './components/column-header'
import { InlineInput as InlineInputComponent } from './components/inline-input'
import { StatusBar } from './components/status-bar'
import { TreeNode } from './components/tree-node'
import { WelcomeScreen } from './components/welcome-screen'
import { explorerLaunchSchema } from './launch-schema'
import { useColumnResize } from './hooks/use-column-resize'
import { useExplorerKeyboard, type SelectMode } from './hooks/use-explorer-keyboard'
import { useRemoteConnection, fetchHomeDir, addonQuery, addonMutation, setServerUrl, setUserUuid, setWorkspaceId } from './hooks/use-remote-connection'
import { useDragDrop } from './hooks/use-drag-drop'

let pendingAutoConnectLocal = 0

export function ExplorerPane({ paneId, isFocused, params }: PaneComponentProps) {
  const [currentPath, setCurrentPath] = useState<string | null>(null)
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [selectedPath, _setSelectedPath] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState<SelectMode>('NORMAL')
  const [showHidden, setShowHidden] = useState(false)
  const [treeKey, setTreeKey] = useState(0)
  const [notif, setNotif] = useState<string | null>(null)
  const [inlineInput, setInlineInput] = useState<InlineInput | null>(null)
  const [restoreSel, setRestoreSel] = useState<string | null | undefined>(undefined)

  const entriesContainerRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLDivElement>(null)
  const scrollThumbRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const pendingPathRef = useRef<string | null>(null)
  const restoreScrollTopRef = useRef(0)
  const restoreSelRef = useRef(restoreSel)
  restoreSelRef.current = restoreSel
  const loadDirectoryRef = useRef<(path: string, addToHistory?: boolean, fallbackPath?: string) => Promise<void>>(null!)

  const remote = useRemoteConnection()

  // Push the current connection's name as the pane's resolved title so the
  // header and sidebar show the connection we're on. The user-set manual pane
  // name still wins — it is checked before this meta in the host's resolution.
  const lastTitleRef = useRef('')
  useEffect(() => {
    if (entries === null) return
    const r = remote.remote
    const label = r.config?.label
      ?? (r.type === 'local' && currentPath ? currentPath.split('/').filter(Boolean).pop() : undefined)
      ?? REMOTE_TYPE_LABEL[r.type]
      ?? 'Explorer'
    if (lastTitleRef.current === label) return
    lastTitleRef.current = label
    paneMetaRegistry.set(paneId, { title: label })
  }, [paneId, entries, currentPath, remote.remote])
  // Forget the pushed title when the pane unmounts so a remount (or a later
  // pane) falls back to the persisted connection state rather than a stale one.
  useEffect(() => () => { paneMetaRegistry.delete(paneId) }, [paneId])

  const { rootRef } = usePane(
    paneId,
    isFocused,
    () => entriesContainerRef.current?.focus(),
    (action, path) => {
      if (action === 'refresh' && currentPath) {
        loadDirectory(currentPath, false)
      } else if (action === 'copy' && path) {
        navigator.clipboard.writeText(path).then(() => setNotif("Copied"))
      } else if (action === 'cut' && path) {
        navigator.clipboard.writeText(path).then(() => setNotif("Cut"))
      } else if (action === 'paste' && currentPath) {
        navigator.clipboard.readText().then((text) => {
          if (text) {
            setNotif("Pasted")
            setTreeKey(k => k + 1)
            loadDirectory(currentPath, false)
          }
        })
      } else if (action === 'delete' && path) {
        remote.deleteEntry(path).then(() => {
          setNotif("Deleted")
          setTreeKey(k => k + 1)
          if (currentPath) loadDirectory(currentPath, false)
        }).catch((e) => setError(String(e)))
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
    storeSetSelectedPath(paneId, path)
  }, [paneId])

  const { colWidths, startResize } = useColumnResize()

  // ── Native drag & drop ─────────────────────────────────────────────────────
  useDragDrop({
    enabled: !!currentPath,
    currentPath,
    rootRef,
    dropTargetRef: scrollContainerRef,
    paneId,
    connectionType: remote.remote.type,
    onDrop: () => {
      if (currentPath) {
        setTreeKey(k => k + 1)
        loadDirectory(currentPath, false)
      }
    },
  })

  // ── Custom scrollbar sync ──────────────────────────────────────────────────
  useEffect(() => {
    const container = scrollContainerRef.current
    const thumb = scrollThumbRef.current
    if (!container || !thumb) return

    const updateThumb = () => {
      const { scrollHeight, clientHeight, scrollTop } = container
      if (scrollHeight <= clientHeight) {
        thumb.style.opacity = '0'
        return
      }
      const ratio = clientHeight / scrollHeight
      const thumbHeight = Math.max(20, ratio * clientHeight)
      const maxTop = clientHeight - thumbHeight
      const top = (scrollTop / (scrollHeight - clientHeight)) * maxTop
      thumb.style.height = `${thumbHeight}px`
      thumb.style.top = `${top}px`
      thumb.style.opacity = '1'
    }

    const showThumb = () => { thumb.style.opacity = '1' }
    const hideThumb = () => { thumb.style.opacity = '0' }

    container.addEventListener('scroll', updateThumb, { passive: true })
    container.addEventListener('mouseenter', showThumb)
    container.addEventListener('mouseleave', hideThumb)
    updateThumb()

    return () => {
      container.removeEventListener('scroll', updateThumb)
      container.removeEventListener('mouseenter', showThumb)
      container.removeEventListener('mouseleave', hideThumb)
    }
  }, [entries])

  // ── Navigation ─────────────────────────────────────────────────────────────
  const loadDirectory = useCallback(async (path: string, addToHistory = true, fallbackPath?: string) => {
    setLoading(true)
    setError(null)
    try {
      const result = await remote.listDirectory(path)
      const sorted = sortEntries(result)
      setEntries(sorted)
      setCurrentPath(path)
      setSelectedPath(null)
      const pendingPath = fallbackPath ?? pendingPathRef.current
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
  }, [showHidden, history, historyIndex, setSelectedPath, remote])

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
  }, [historyIndex, loadDirectory])

  const goHome = useCallback(() => {
    if (remote.remote.type !== 'local') {
      loadDirectory(remote.remote.rootPath)
    } else {
      fetchHomeDir().then((home) => loadDirectory(home))
    }
  }, [loadDirectory, remote.remote])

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

  const displayEntries = entries ? entries.filter(e => showHidden || !e.name.startsWith('.')) : []

  // ── Connection handling ────────────────────────────────────────────────────
  const lastSavedRef = useRef('')
  // `initialPath` lets a restore jump straight to the last visited folder
  // instead of landing on the connection root.
  const handleConnect = useCallback((config: RemoteConnectionConfig, rootPath: string, initialPath?: string) => {
    remote.connect(config, rootPath)
    const path = initialPath || rootPath || ''
    if (path) {
      setHistory([])
      setHistoryIndex(-1)
      setEntries(null)
      loadDirectory(path)
    } else {
      fetchHomeDir().then((home) => {
        setHistory([])
        setHistoryIndex(-1)
        setEntries(null)
        loadDirectory(home)
      })
    }
  }, [remote, loadDirectory])

  const handleDisconnect = useCallback(() => {
    remote.disconnect()
    setHistory([])
    setHistoryIndex(-1)
    setEntries(null)
    setLoading(false)
    setCurrentPath(null)
    // Forget the last connection so a page refresh doesn't auto-reconnect.
    lastSavedRef.current = ''
    addonMutation('save_state', {
      pane_id: paneId,
      state: { type: 'local', connectionId: null, rootPath: '', path: '' },
    }, paneId).catch(() => {})
  }, [remote, paneId])

  // ── Persist connection + current directory (like the terminal addon) ──────
  // The addon writes the state into the pane's `extra` (returned as `params` on
  // refresh) and into `panes.cwd` for local browsing, so the pane reopens on
  // the same connection and folder after a page refresh.
  const persistState = useCallback(async () => {
    const r = remote.remote
    await addonMutation('save_state', {
      pane_id: paneId,
      state: {
        type: r.type,
        connectionId: r.connectionId,
        rootPath: r.rootPath,
        path: currentPath ?? '',
      },
    }, paneId)
  }, [remote.remote, currentPath, paneId])

  useEffect(() => {
    if (entries === null) return
    const r = remote.remote
    const key = `${r.type}|${r.connectionId ?? ''}|${currentPath ?? ''}`
    if (key === lastSavedRef.current) return
    lastSavedRef.current = key
    persistState().catch(() => {})
  }, [currentPath, remote.remote, entries, persistState])

  // ── Keyboard ───────────────────────────────────────────────────────────────
  useExplorerKeyboard({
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
  })

  // ── Inline input ───────────────────────────────────────────────────────────
  const inlineInputRef = useRef(inlineInput)
  inlineInputRef.current = inlineInput
  const currentPathRef = useRef(currentPath)
  currentPathRef.current = currentPath
  // Stable refs for the mount-time restore effect (see above).
  const handleConnectRef = useRef(handleConnect)
  handleConnectRef.current = handleConnect
  const paramsRef = useRef(params)
  paramsRef.current = params

  const submitInlineInput = async (value: string) => {
    const input = inlineInputRef.current
    if (!input || !currentPathRef.current) return
    if (input.mode === 'create') {
      const isDir = value.endsWith('/')
      const clean = isDir ? value.slice(0, -1) : value
      if (!clean) { setInlineInput(null); return }
      const full = currentPathRef.current + '/' + clean
      try { await remote.createEntry(full, isDir) }
      catch (e) { console.error('Create failed:', e) }
      setTreeKey(k => k + 1)
      setRestoreSel(full)
      loadDirectoryRef.current(currentPathRef.current, false)
    } else {
      const parent = input.path.substring(0, input.path.lastIndexOf('/'))
      const newPath = parent + '/' + value
      try { await remote.renameEntry(input.path, newPath) }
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
    if (currentPath) loadDirectory(currentPath, false)
  }, [showHidden])

  // ── Auto-connect to local home (triggered by Cmd+E shortcut) ──────────────
  useEffect(() => {
    if (entries !== null) return
    if (pendingAutoConnectLocal > 0) {
      pendingAutoConnectLocal--
      const config: RemoteConnectionConfig = { type: 'local', id: crypto.randomUUID(), label: 'Local', path: '' }
      handleConnect(config, '')
    }
  }, [entries, handleConnect])

  // ── Auto-connect on mount (restore persisted state, then launch presets) ──
  // Runs only while `entries` is still null. The connection callbacks and
  // `params` are read through refs so the effect deps stay stable — the remote
  // hook returns a fresh object every render, which would otherwise re-fire
  // this effect in a loop while the initial load is in flight.
  useEffect(() => {
    if (entries !== null) return
    const hc = handleConnectRef.current
    const p = paramsRef.current

    // 1) Restore the last connection + directory from a previous session. The
    //    saved state arrives in `params` (the pane's `extra`), which the addon
    //    persists on every connect/navigation. Only the connection *id* is
    //    stored — the config is re-fetched so credential edits are honored and
    //    secrets never end up in the pane's `extra`.
    const saved = (p as { explorer?: ExplorerPersistedState } | undefined)?.explorer
    if (saved?.path) {
      if (saved.connectionId) {
        ;(async () => {
          try {
            const res = await addonQuery<{ connections: RemoteConnectionConfig[] }>('get_saved_connections', {})
            const config = (res.connections || []).find(c => c.id === saved.connectionId)
            if (config) {
              const rootPath = saved.rootPath || (config.type === 'local' ? config.path : '/')
              hc(config, rootPath, saved.path)
            }
          } catch {}
        })()
      } else {
        // Plain local browsing — jump straight to the last visited folder.
        loadDirectoryRef.current(saved.path, false)
      }
      return
    }

    // 2) Launch params (pane opened with a saved preset).
    const launch = (p as { launch?: { connectionId?: string; rootPath?: string } } | undefined)?.launch
    if (!launch?.connectionId) return
    ;(async () => {
      try {
        const res = await addonQuery<{ connections: RemoteConnectionConfig[] }>('get_saved_connections', {})
        const config = (res.connections || []).find(c => c.id === launch.connectionId)
        if (config) {
          const rootPath = launch.rootPath || (config.type === 'local' ? config.path : '/')
          hc(config, rootPath)
        }
      } catch {}
    })()
  }, [entries])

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
  const fileCount = displayEntries.filter(e => !e.is_dir).length
  const folderCount = displayEntries.filter(e => e.is_dir).length
  const canGoUp = currentPath && currentPath !== "/" && currentPath.split('/').filter(Boolean).length > 0

  return (
    <div ref={rootRef} className="w-full h-full flex flex-col text-xs">
      {entries && (
        <Toolbar
          currentPath={currentPath}
          loading={loading}
          historyIndex={historyIndex}
          historyLength={history.length}
          canGoUp={!!canGoUp}
          remoteType={remote.remote.type}
          remoteLabel={remote.remote.config?.label}
          onBack={goBack}
          onForward={goForward}
          onUp={goUp}
          onHome={goHome}
          onRefresh={refresh}
          onDisconnect={handleDisconnect}
        />
      )}

      <div className="relative flex-1 min-h-0 overflow-hidden">

        {inlineInput && (
          <InlineInputComponent
            input={inlineInput}
            onSubmit={submitInlineInput}
            onCancel={cancelInlineInput}
          />
        )}
        {loading && !entries ? (
          <div className="flex items-center justify-center h-full">
            <Spinner className="w-4 h-4 text-muted-foreground animate-spin" />
            <span className="ml-2 text-muted-foreground">Loading...</span>
          </div>
        ) : !entries ? (
          <WelcomeScreen onConnect={handleConnect} />
        ) : error ? (
          <div className="p-4 text-red-400">{error}</div>
        ) : entries ? (
          <div ref={scrollContainerRef} className="h-full overflow-auto explorer-scroll relative">
            <div
              ref={scrollThumbRef}
              className="custom-scrollbar"
            />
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
                    paneId={paneId}
                    connectionType={remote.remote.type}
                    onSelect={handleSelect}
                    onNavigate={handleNavigate}
                    listDirectory={remote.remote.type !== 'local' ? remote.listDirectory : undefined}
                  />
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>

      {entries && (
        <StatusBar
          showHidden={showHidden}
          notif={notif}
          selectedCount={selectedPaths.size}
          fileCount={fileCount}
          folderCount={folderCount}
        />
      )}
    </div>
  )
}

export function register(): void {
  paneRegistry.register({
    kind: 'explorer',
    title: 'Explorer',
    icon: ({ className }: { className?: string }) => (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 6a2 2 0 0 1 2-2h1.745a2 2 0 0 1 1.322.5l2.272 2a2 2 0 0 0 1.322.5H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      </svg>
    ),
    component: ExplorerPane,
    resolveTitle: (extra?: Record<string, unknown>) => {
      const explorer = extra?.explorer as ExplorerPersistedState | undefined
      if (!explorer) return undefined
      if (explorer.type === 'local') {
        const name = explorer.path?.split('/').filter(Boolean).pop()
        return name || 'Local'
      }
      return REMOTE_TYPE_LABEL[explorer.type] ?? explorer.type
    },
    launchSchema: explorerLaunchSchema,
    contextMenuActions: (paneId: number, targetPath?: string) => {
      const hasSelection = targetPath !== undefined && targetPath !== null
      return [
        {
          label: 'Refresh', shortcut: 'r', action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'refresh' } }))
          }
        },
        ...(hasSelection ? [
          {
            label: 'Copy', shortcut: 'c', action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'copy', path: targetPath } }))
            }
          },
          {
            label: 'Cut', shortcut: 'x', action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'cut', path: targetPath } }))
            }
          },
        ] : []),
        {
          label: 'Paste', shortcut: 'p', action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'paste' } }))
          }
        },
        {
          label: 'New File', shortcut: 'n', action: () => {
            window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'new-file' } }))
          }
        },
        ...(hasSelection ? [
          {
            label: 'Rename', shortcut: 'R', action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'rename', path: targetPath } }))
            }
          },
          {
            label: 'Delete', shortcut: 'd', danger: true, action: () => {
              window.dispatchEvent(new CustomEvent('pane-action', { detail: { paneId, action: 'delete', path: targetPath } }))
            }
          },
        ] : []),
      ]
    },
    registerBindings() {
      return [
        {
          id: 'new-explorer',
          keys: [{ key: 'e', meta: true, shift: true }],
          description: 'New Explorer pane',
          action: () => {
            window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'explorer' } }))
          },
        },
        {
          id: 'open-local-explorer',
          keys: [{ key: 'e', meta: true }],
          description: 'Open local explorer in home directory',
          action: () => {
            pendingAutoConnectLocal++
            window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: 'explorer' } }))
          },
        },
      ]
    },
  })
}

export function unregister(): void {
  paneRegistry.unregister('explorer')
}

// Backward compatibility alias
export const registerExplorerPane = register

export { setServerUrl, setUserUuid, setWorkspaceId }
