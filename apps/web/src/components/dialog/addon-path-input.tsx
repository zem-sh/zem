import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { addonQuery } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Cancel01Icon, CheckIcon, Folder01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { Icon, Input } from '@zem-sh/ui'
import { LoadingIndicator } from '@/components/loading-indicator'

interface DirHit {
  name: string
  path: string
}

/**
 * Path input for `path` operation parameters: free text plus the same
 * directory search/select menu the session working-directory setting uses.
 */
export function AddonPathInput({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [showDropdown, setShowDropdown] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
  const inputContainerRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const searchDirectories = useCallback(async (query: string) => {
    setIsSearching(true)
    try {
      const result = await addonQuery<{ items: DirHit[] }>(
        'sh.zem.base',
        'search_dirs',
        { query, limit: 20 },
        { scope: 'pane', pane: 'sh.zem.base:explorer' },
      )
      setSearchResults(result.items || [])
      setActiveIndex(-1)
    } catch {
      setSearchResults([])
    } finally {
      setIsSearching(false)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)
    }
  }, [])

  useEffect(() => {
    if (!showDropdown) return
    const handler = (event: MouseEvent) => {
      const target = event.target as Node
      if (dropdownRef.current?.contains(target)) return
      if (inputContainerRef.current?.contains(target)) return
      setShowDropdown(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showDropdown])

  const updateDropdownPosition = () => {
    if (!inputContainerRef.current) return
    const rect = inputContainerRef.current.getBoundingClientRect()
    setDropdownStyle({
      position: 'fixed',
      top: `${rect.bottom + 4}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      zIndex: 9999,
    })
  }

  const handleSearchChange = (next: string) => {
    onChange(next)
    setActiveIndex(-1)
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)
    searchTimeoutRef.current = setTimeout(() => searchDirectories(next.trim()), 100)
  }

  const handleFocus = () => {
    setShowDropdown(true)
    updateDropdownPosition()
    void searchDirectories(value.trim())
  }

  const handleSelect = (path: string) => {
    onChange(path)
    setShowDropdown(false)
    setActiveIndex(-1)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      if (searchResults.length > 0) {
        setActiveIndex(current => Math.min(current + 1, searchResults.length - 1))
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      if (searchResults.length > 0) {
        setActiveIndex(current => (current <= 0 ? 0 : current - 1))
      }
      return
    }
    if (event.key === 'Enter' && activeIndex >= 0 && activeIndex < searchResults.length) {
      event.preventDefault()
      event.stopPropagation()
      const entry = searchResults[activeIndex]
      if (entry) handleSelect(entry.path)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setShowDropdown(false)
      setActiveIndex(-1)
    }
  }

  return (
    <div ref={inputContainerRef} className="relative">
      <Input
        id={id}
        type="text"
        value={value}
        onChange={event => handleSearchChange(event.target.value)}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        placeholder={placeholder || 'Type a path or search…'}
        spellCheck={false}
        startAddon={<Icon icon={Search01Icon} />}
        endAddon={
          value ? (
            <button
              type="button"
              onClick={() => {
                onChange('')
                setShowDropdown(false)
              }}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Clear path"
            >
              <Icon icon={Cancel01Icon} size="md" />
            </button>
          ) : undefined
        }
      />
      {showDropdown &&
        createPortal(
          <div
            ref={dropdownRef}
            style={dropdownStyle}
            className="h-48 overflow-hidden rounded-lg bg-popover shadow-md ring-1 ring-foreground/10"
            onMouseDown={event => event.preventDefault()}
          >
            {isSearching ? (
              <div className="flex h-full items-center justify-center">
                <LoadingIndicator size="md" />
              </div>
            ) : searchResults.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No directories found
              </div>
            ) : (
              <div className="h-full overflow-auto py-1">
                {searchResults.map((entry, index) => (
                  <button
                    key={entry.path}
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(entry.path)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent',
                      (activeIndex === index || value === entry.path) && 'bg-accent',
                    )}
                  >
                    <Icon icon={Folder01Icon} size="md" className="shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{entry.name}</div>
                      <div className="truncate text-[10px] text-muted-foreground">{entry.path}</div>
                    </div>
                    {value === entry.path && (
                      <Icon icon={CheckIcon} size="md" className="shrink-0 text-primary" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
