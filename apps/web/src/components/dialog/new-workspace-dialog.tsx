import { useState, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { apiFetch, addonCommand } from '@/lib/api-client'
import { Search, Folder, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'

interface DirHit {
  name: string
  path: string
}

interface NewWorkspaceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreate: (name: string, baseDirectory: string | null) => void
  loading?: boolean
}

export function NewWorkspaceDialog({ open, onOpenChange, onCreate, loading }: NewWorkspaceDialogProps) {
  const [name, setName] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [showDropdown, setShowDropdown] = useState(false)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
  const wrapperRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (open) {
      setName('')
      setSelectedPath(null)
      setSearchQuery('')
      setSearchResults([])
      setShowDropdown(false)
    }
  }, [open])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node
      const isOutsideWrapper = wrapperRef.current && !wrapperRef.current.contains(target)
      const isOutsideDropdown = dropdownRef.current && !dropdownRef.current.contains(target)
      if (isOutsideWrapper && isOutsideDropdown) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)
      abortRef.current?.abort()
    }
  }, [])

  const searchDirectories = useCallback(async (query: string) => {
    if (abortRef.current) abortRef.current.abort()
    const controller = new AbortController()
    abortRef.current = controller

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

  const positionDropdown = useCallback(() => {
    if (wrapperRef.current) {
      const rect = wrapperRef.current.getBoundingClientRect()
      setDropdownStyle({
        position: 'fixed',
        top: rect.bottom + 4,
        left: rect.left,
        width: rect.width,
      })
    }
  }, [])

  const handleSearchChange = (value: string) => {
    setSearchQuery(value)
    setSelectedPath(value)
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)
    searchTimeoutRef.current = setTimeout(() => searchDirectories(value), 100)
  }

  const handleSelectDirectory = (path: string) => {
    setSelectedPath(path)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
  }

  const handleSubmit = () => {
    const trimmed = name.trim()
    if (trimmed) onCreate(trimmed, selectedPath)
  }

  const openDropdown = () => {
    positionDropdown()
    if (!searchQuery && !selectedPath) {
      searchDirectories('')
    }
    setShowDropdown(true)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onOpenChange(false) }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogTitle>New Workspace</DialogTitle>
        <div className="space-y-4">
          <Field>
            <FieldLabel>Name</FieldLabel>
            <Input
              ref={inputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit() }}
              placeholder="Workspace name"
            />
          </Field>

          <Field>
            <FieldLabel>Base Directory (optional)</FieldLabel>
            <div className="relative" ref={wrapperRef}>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <Input
                  value={searchQuery || selectedPath || ''}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  onFocus={openDropdown}
                  placeholder="Type a path or search directories..."
                  className="pl-8 pr-8"
                />
                {(searchQuery || selectedPath) && (
                  <button
                    onClick={() => {
                      setSearchQuery('')
                      setSelectedPath(null)
                      setSearchResults([])
                      setShowDropdown(false)
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSubmit} className="flex-1" disabled={!name.trim() || loading}>
            {loading ? 'Creating...' : 'Create'}
          </Button>
        </DialogFooter>
      </DialogContent>

      {showDropdown && createPortal(
        <div ref={dropdownRef} style={dropdownStyle} className="z-50 bg-popover border border-border rounded-lg shadow-lg h-48">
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
                    "w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-accent transition-colors",
                    selectedPath === entry.path && "bg-accent"
                  )}
                >
                  <Folder className="size-3.5 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate">{entry.name}</div>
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
    </Dialog>
  )
}
