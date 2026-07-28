import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { apiFetch, addonCommand } from '@/lib/api-client'
import { updateProject } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { Search, Folder, Check, X } from 'lucide-react'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'

interface DirHit {
  name: string
  path: string
}

interface DirectoryTabProps {
  projectId: number
  currentCwd: string | null
}

export function DirectoryTab({ projectId, currentCwd }: DirectoryTabProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(currentCwd)
  const [showDropdown, setShowDropdown] = useState(false)
  const [saving, setSaving] = useState(false)
  const dirDropdownRef = useRef<HTMLDivElement>(null)
  const inputContainerRef = useRef<HTMLDivElement>(null)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
  const dirSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    setSelectedPath(currentCwd)
  }, [currentCwd])

  useEffect(() => {
    return () => {
      if (dirSearchTimeoutRef.current) clearTimeout(dirSearchTimeoutRef.current)
      dirAbortRef.current?.abort()
    }
  }, [])

  const searchDirectories = useCallback(async (query: string) => {
    if (dirAbortRef.current) dirAbortRef.current.abort()
    const controller = new AbortController()
    dirAbortRef.current = controller
    setIsSearching(true)
    setShowDropdown(true)
    try {
      const result = await addonCommand<{ items: DirHit[] }>('com.zem.explorer', 'search_dirs', { query, limit: 20 }, 'explorer')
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

  const hasChanges = selectedPath !== currentCwd

  const handleSave = async () => {
    setSaving(true)
    try {
      await updateProject(projectId, undefined, selectedPath || undefined)
    } finally {
      setSaving(false)
    }
  }

  const handleClear = () => {
    setSelectedPath(null)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium text-foreground mb-1">Working Directory</h3>
        <p className="text-[10px] text-muted-foreground mb-3">
          New terminal panes will start from this directory. If not set, they fall back to the workspace base directory.
        </p>
      </div>

      <div className="flex items-center justify-between px-2 py-1.5 bg-muted/50 rounded-lg">
        <span className="text-xs text-muted-foreground">Current</span>
        <span className="text-xs font-mono text-foreground truncate max-w-[300px]">
          {currentCwd || '(not set — uses workspace base)'}
        </span>
      </div>

      <div ref={inputContainerRef} className="relative">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input
            value={searchQuery || selectedPath || ''}
            onChange={(e) => handleSearchChange(e.target.value)}
            onFocus={handleFocus}
            placeholder="Type a path or search..."
            className="pl-8 pr-8"
          />
          {(searchQuery || selectedPath) && (
            <button
              onClick={handleClear}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2">
        <Button onClick={handleSave} disabled={!hasChanges || saving} size="sm">
          {saving ? 'Saving...' : 'Save'}
        </Button>
        <Button onClick={handleClear} variant="outline" size="sm" disabled={!selectedPath && !currentCwd}>
          Clear
        </Button>
      </div>

      {showDropdown && createPortal(
        <div
          ref={dirDropdownRef}
          style={dropdownStyle}
          className="bg-popover border border-border rounded-lg shadow-lg h-48 overflow-hidden"
          onMouseDown={(e) => e.preventDefault()}
        >
          {isSearching ? (
            <div className="flex items-center justify-center h-full">
              <DotmSquare17 size={24} dotSize={2.5} speed={3} />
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
                  <Folder className="size-3.5 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{entry.name}</div>
                    <div className="text-[10px] text-muted-foreground truncate">{entry.path}</div>
                  </div>
                  {selectedPath === entry.path && (
                    <Check className="size-3.5 text-primary shrink-0" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  )
}
