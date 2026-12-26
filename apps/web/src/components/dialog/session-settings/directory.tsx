import { forwardRef, useState, useRef, useEffect, useCallback, useImperativeHandle } from 'react'
import { createPortal } from 'react-dom'
import { addonQuery, sessionApi } from '@/lib/api'
import { updateSession } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { Cancel01Icon, CheckIcon, Folder01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { Icon, Input } from '@zem-sh/ui'
import { LoadingIndicator } from '@/components/loading-indicator'

interface DirHit {
  name: string
  path: string
}

export interface DirectoryTabHandle {
  save: () => Promise<void>
}

interface DirectoryState {
  hasChanges: boolean
  saving: boolean
}

interface DirectoryTabProps {
  sessionId: number
  currentCwd: string | null
  resolvedCwd: string | null
  onResolvedCwdChange?: (resolvedCwd: string | null) => void
  /** Reports dirty/saving state so the General tab's shared Save button can react. */
  onStateChange?: (state: DirectoryState) => void
}

/** An empty stored cwd means "no override" (the session uses its auto directory). */
function normalizeCwd(value: string | null | undefined): string | null {
  return value && value.trim() ? value : null
}

export const DirectoryTab = forwardRef<DirectoryTabHandle, DirectoryTabProps>(function DirectoryTab(
  { sessionId, currentCwd, resolvedCwd, onResolvedCwdChange, onStateChange },
  ref,
) {
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(normalizeCwd(currentCwd))
  const [showDropdown, setShowDropdown] = useState(false)
  const [saving, setSaving] = useState(false)
  // The authoritative current directory. Tracks the prop (set when the dialog
  // opens) and is refreshed live whenever `session_cwd_changed` fires.
  const [liveCwd, setLiveCwd] = useState<string | null>(normalizeCwd(currentCwd))
  const dirDropdownRef = useRef<HTMLDivElement>(null)
  const inputContainerRef = useRef<HTMLDivElement>(null)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
  const dirSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const next = normalizeCwd(currentCwd)
    setLiveCwd(next)
    setSelectedPath(next)
  }, [currentCwd])

  // Refetch the session and re-sync the displayed directory, search box, and
  // resolved-cwd callback. Shared by the live `session_cwd_changed` listener
  // and by Save so the two paths can't drift.
  const syncFromServer = async () => {
    const p = await sessionApi.get(sessionId)
    const nextCwd = normalizeCwd(p.cwd)
    setLiveCwd(nextCwd)
    setSelectedPath(nextCwd)
    onResolvedCwdChange?.(p.resolved_cwd ?? null)
    setSearchQuery('')
    setSearchResults([])
  }

  useEffect(() => {
    const handler = async (e: Event) => {
      const payload = (e as CustomEvent).detail
      if (!payload || payload.session_id !== sessionId) return
      try {
        await syncFromServer()
      } catch { /* keep current state on failure */ }
    }
    window.addEventListener('session_cwd_changed', handler)
    return () => window.removeEventListener('session_cwd_changed', handler)
  }, [sessionId])

  useEffect(() => {
    return () => {
      if (dirSearchTimeoutRef.current) clearTimeout(dirSearchTimeoutRef.current)
      dirAbortRef.current?.abort()
    }
  }, [])

  // Close the dropdown on any pointer press outside the input and the dropdown.
  useEffect(() => {
    if (!showDropdown) return
    const handler = (e: MouseEvent) => {
      const target = e.target as Node
      if (dirDropdownRef.current?.contains(target)) return
      if (inputContainerRef.current?.contains(target)) return
      setShowDropdown(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showDropdown])

  const searchDirectories = useCallback(async (query: string) => {
    if (dirAbortRef.current) dirAbortRef.current.abort()
    const controller = new AbortController()
    dirAbortRef.current = controller
    setIsSearching(true)
    setShowDropdown(true)
    try {
      const result = await addonQuery<{ items: DirHit[] }>('sh.zem.base', 'search_dirs', { query, limit: 20 }, { scope: 'pane', pane: 'sh.zem.base:explorer' })
      setSearchResults(result.items || [])
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setSearchResults([])
    } finally {
      setIsSearching(false)
    }
  }, [])

  const handleSearchChange = (value: string) => {
    setSearchQuery(value)
    setSelectedPath(null)
    if (dirSearchTimeoutRef.current) clearTimeout(dirSearchTimeoutRef.current)
    dirSearchTimeoutRef.current = setTimeout(() => searchDirectories(value), 100)
  }

  const handleSelectDirectory = (path: string) => {
    setSelectedPath(path)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
  }

  const updateDropdownPosition = () => {
    if (inputContainerRef.current) {
      const rect = inputContainerRef.current.getBoundingClientRect()
      setDropdownStyle({
        position: 'fixed',
        top: `${rect.bottom + 4}px`,
        left: `${rect.left}px`,
        width: `${rect.width}px`,
        zIndex: 9999,
      })
    }
  }

  const handleFocus = () => {
    if (!searchQuery && !selectedPath) {
      searchDirectories('')
      setShowDropdown(true)
    } else if (!!searchQuery) {
      setShowDropdown(true)
    }
    setTimeout(updateDropdownPosition, 0)
  }

  // A typed-but-not-selected path lives only in `searchQuery` (selecting from
  // the dropdown sets `selectedPath`), so Save must fall back to it.
  const pendingPath = selectedPath ?? (searchQuery.trim() || null)

  const hasChanges = pendingPath !== normalizeCwd(liveCwd)

  const handleSave = async () => {
    if (!hasChanges || saving) return
    setSaving(true)
    try {
      // An empty string clears the working directory; `undefined` would be
      // dropped from the request and leave the current directory unchanged.
      await updateSession(sessionId, undefined, pendingPath ?? '')
      await syncFromServer()
    } finally {
      setSaving(false)
    }
  }

  useImperativeHandle(ref, () => ({ save: handleSave }))

  useEffect(() => {
    onStateChange?.({ hasChanges, saving })
  }, [hasChanges, saving, onStateChange])

  // Dismiss the search box / selected path locally without touching the server.
  const handleClearSelection = () => {
    setSelectedPath(null)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
  }

  return (
    <DialogSection
      title="DIRECTORY"
      itemId="session-directory"
      description="New panes start here; otherwise Zem uses the last terminal directory."
    >
      <DialogRow
        label="Current"
        itemId="session-directory-current"
        description="The directory new panes start in"
      >
        <span className="text-xs font-mono text-foreground truncate max-w-[300px]">
          {liveCwd || (resolvedCwd ? `${resolvedCwd} (auto)` : '(not set)')}
        </span>
      </DialogRow>

      <div className="rounded-lg bg-muted p-2" data-dialog-item="session-directory-search">
        <span className="mb-1 block px-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Search or type a path</span>
        <div ref={inputContainerRef}>
          <Input
            value={searchQuery || selectedPath || ''}
            onChange={(e) => handleSearchChange(e.target.value)}
            onFocus={handleFocus}
            placeholder="Type a path or search..."
            startAddon={<Icon icon={Search01Icon} />}
            endAddon={
              (searchQuery || selectedPath) && (
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Icon icon={Cancel01Icon} size="md" />
                </button>
              )
            }
          />
        </div>
      </div>

      {showDropdown && createPortal(
        <div
          ref={dirDropdownRef}
          style={dropdownStyle}
          className="bg-popover rounded-lg shadow-md ring-1 ring-foreground/10 h-48 overflow-hidden"
          onMouseDown={(e) => e.preventDefault()}
        >
          {isSearching ? (
            <div className="flex items-center justify-center h-full">
              <LoadingIndicator size="md" />
            </div>
          ) : searchResults.length === 0 ? (
            <div className="flex items-center justify-center h-full text-xs text-muted-foreground">
              No directories found
            </div>
          ) : (
            <div className="py-1 overflow-auto h-full">
              {searchResults.map((entry) => (
                <button
                  key={entry.path}
                  onClick={() => handleSelectDirectory(entry.path)}
                  className={cn(
                    "w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-accent transition-colors text-xs",
                    selectedPath === entry.path && "bg-accent"
                  )}
                >
                  <Icon icon={Folder01Icon} size="md" className="text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{entry.name}</div>
                    <div className="text-[10px] text-muted-foreground truncate">{entry.path}</div>
                  </div>
                  {selectedPath === entry.path && (
                    <Icon icon={CheckIcon} size="md" className="text-primary shrink-0" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </DialogSection>
  )
})
