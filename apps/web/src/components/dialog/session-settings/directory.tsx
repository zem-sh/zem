import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { addonQuery } from '@/lib/api-client'
import { sessionApi } from '@/lib/api'
import { updateSession } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { Cancel01Icon, CheckIcon, Folder01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { Icon, Input, Button } from '@zem-sh/ui'
import { LoadingIndicator } from '@/components/loading-indicator'

interface DirHit {
  name: string
  path: string
}

interface DirectoryTabProps {
  sessionId: number
  currentCwd: string | null
  resolvedCwd: string | null
  onResolvedCwdChange?: (resolvedCwd: string | null) => void
}

export function DirectoryTab({ sessionId, currentCwd, resolvedCwd, onResolvedCwdChange }: DirectoryTabProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(currentCwd)
  const [showDropdown, setShowDropdown] = useState(false)
  const [saving, setSaving] = useState(false)
  // The authoritative current directory. Tracks the prop (set when the dialog
  // opens) and is refreshed live whenever `session_cwd_changed` fires.
  const [liveCwd, setLiveCwd] = useState<string | null>(currentCwd)
  const dirDropdownRef = useRef<HTMLDivElement>(null)
  const inputContainerRef = useRef<HTMLDivElement>(null)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
  const dirSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    setLiveCwd(currentCwd)
    setSelectedPath(currentCwd)
  }, [currentCwd])

  // Refetch the session and re-sync the displayed directory, search box, and
  // resolved-cwd callback. Shared by the live `session_cwd_changed` listener
  // and by `handleClear` so the two paths can't drift.
  const syncFromServer = async () => {
    const p = await sessionApi.get(sessionId)
    setLiveCwd(p.cwd ?? null)
    setSelectedPath(p.cwd ?? null)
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

  const hasChanges = pendingPath !== liveCwd

  const handleSave = async () => {
    setSaving(true)
    try {
      await updateSession(sessionId, undefined, pendingPath || undefined)
      await syncFromServer()
    } finally {
      setSaving(false)
    }
  }

  // Clear the working directory immediately: send an empty cwd so the server
  // persists the cleared state (a `undefined` cwd is dropped from the request
  // and would leave the current directory unchanged). Re-sync from the server
  // so the auto directory (temp cwd / base) is shown, mirroring the live
  // `session_cwd_changed` handler.
  const handleClear = async () => {
    setSaving(true)
    try {
      await updateSession(sessionId, undefined, '')
      await syncFromServer()
      setShowDropdown(false)
    } finally {
      setSaving(false)
    }
  }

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
      actions={
        <>
          <Button onClick={handleClear} variant="ghost" disabled={(!pendingPath && !liveCwd) || saving}>
            {saving ? 'Clearing...' : 'Clear'}
          </Button>
          <Button onClick={handleSave} variant="outline" disabled={!hasChanges || saving} >
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </>
      }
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
}
