import { useState, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { createSession } from '@/lib/queries'
import { apiFetch } from '@/lib/api-client'
import { addonQuery } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Cancel01Icon, CheckIcon, Folder01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Button,
  Input,
  Field,
  FieldLabel,
} from '@zem-sh/ui'
import { LoadingIndicator } from '@/components/loading-indicator'

interface DirHit {
  name: string
  path: string
}

interface CreateSessionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultName?: string
}

export function CreateSessionDialog({ open, onOpenChange, defaultName }: CreateSessionDialogProps) {
  const [name, setName] = useState(defaultName ?? '')
  const [creating, setCreating] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [showDropdown, setShowDropdown] = useState(false)
  const dirDropdownRef = useRef<HTMLDivElement>(null)
  const inputContainerRef = useRef<HTMLDivElement>(null)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
  const dirSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (open) {
      setName(defaultName ?? '')
      setCreating(false)
      setSelectedPath(null)
      setSearchQuery('')
      setSearchResults([])
      setShowDropdown(false)
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 0)
    }
  }, [open, defaultName])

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

  const handleCreate = useCallback(async () => {
    const sessionName = name.trim()
    if (!sessionName) return
    setCreating(true)
    try {
      await createSession(sessionName, selectedPath || undefined)
      onOpenChange(false)
    } catch {
      setCreating(false)
    }
  }, [name, selectedPath, onOpenChange])

  const handleCancel = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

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

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <Field>
          <FieldLabel>Session Name</FieldLabel>
          <Input
            ref={inputRef}
            placeholder="Untitled"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleCreate() }}
          />
        </Field>
        <Field>
          <FieldLabel>Working Directory (optional)</FieldLabel>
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
                    onClick={() => {
                      setSearchQuery('')
                      setSelectedPath(null)
                      setSearchResults([])
                      setShowDropdown(false)
                    }}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <Icon icon={Cancel01Icon} size="md" />
                  </button>
                )
              }
            />
          </div>
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={handleCancel} disabled={creating}>Cancel</Button>
          <Button onClick={handleCreate} className='w-32' disabled={!name.trim() || creating}>Create</Button>
        </DialogFooter>
      </DialogContent>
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
    </Dialog>
  )
}
