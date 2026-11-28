import { useState } from 'react'
import { Icon } from '@zem-sh/pane'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DialogSection } from '../shared'
import { apiFetch, apiPut, addonQuery } from '@/lib/api-client'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/toast-provider'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, CheckIcon, Folder01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { useRef, useEffect, useCallback } from 'react'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'

interface ServerInfo {
  version: string
  uptime: string
  data_dir: string
  platform: string
  pid: number
  address: string
  base_directory: string | null
}

interface DirHit {
  name: string
  path: string
}

export function ServerInfoPanel() {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [showDropdown, setShowDropdown] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const { data: info, isLoading } = useQuery({
    queryKey: ['server-info'],
    queryFn: async () => {
      const res = await apiFetch<{ data: ServerInfo }>('/api/admin/server-info')
      return res.data
    },
    staleTime: 30_000,
  })

  const baseDirectoryMutation = useMutation({
    mutationFn: async (baseDirectory: string | null) => {
      return apiPut<{ data: { ok: boolean } }>('/api/admin/base-directory', { base_directory: baseDirectory })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['server-info'] })
    },
  })

  // Initialize selected path when info loads
  useState(() => {
    if (info?.base_directory) {
      setSelectedPath(info.base_directory)
    }
  })

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Clean up timeout and abort on unmount
  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current)
      }
      abortRef.current?.abort()
    }
  }, [])

  const searchDirectories = useCallback(async (query: string) => {
    if (abortRef.current) {
      abortRef.current.abort()
    }
    const controller = new AbortController()
    abortRef.current = controller

    setIsSearching(true)
    setShowDropdown(true)

    try {
      const result = await addonQuery<{ items: DirHit[] }>('sh.zem.base', 'search_dirs', { query, limit: 20 }, 'explorer')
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
    setSelectedPath(value)

    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current)
    }
    searchTimeoutRef.current = setTimeout(() => {
      searchDirectories(value)
    }, 100)
  }

  const handleSelectDirectory = (path: string) => {
    setSelectedPath(path)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
    inputRef.current?.focus()
  }

  const handleSaveBaseDirectory = async () => {
    if (selectedPath === info?.base_directory) {
      return
    }

    try {
      await baseDirectoryMutation.mutateAsync(selectedPath)
      showToast({
        title: 'Base directory updated',
        description: `Server base directory set to "${selectedPath}"`,
        status: 'success',
      })
    } catch (e: any) {
      showToast({
        title: 'Failed to update base directory',
        description: e?.message || 'Could not update base directory',
        status: 'error',
      })
    }
  }

  const handleClearBaseDirectory = async () => {
    try {
      await baseDirectoryMutation.mutateAsync(null)
      setSelectedPath('')
      showToast({
        title: 'Base directory cleared',
        description: 'Server base directory restriction removed',
        status: 'success',
      })
    } catch (e: any) {
      showToast({
        title: 'Failed to clear base directory',
        description: e?.message || 'Could not clear base directory',
        status: 'error',
      })
    }
  }

  const hasBaseDirectoryChanges = selectedPath !== (info?.base_directory || '')

  return (
    <div className="space-y-4">
      <DialogSection title="SERVER INFO" loading={isLoading}>
        {!info ? null : (
          <div className="space-y-1">
            {[
              { label: 'Version', value: info.version },
              { label: 'Uptime', value: info.uptime },
              { label: 'Platform', value: info.platform },
              { label: 'PID', value: String(info.pid) },
              { label: 'Address', value: info.address },
              { label: 'Data Directory', value: info.data_dir },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between px-2 py-1.5">
                <span className="text-xs text-muted-foreground">{item.label}</span>
                <span className="text-xs font-mono text-foreground">{item.value}</span>
              </div>
            ))}
          </div>
        )}
      </DialogSection>

      <DialogSection
        title="BASE DIRECTORY"
        description="Restrict server file operations to a specific directory. Admin users can bypass this restriction."
        firstSection={false}
        actions={
          <Button
            onClick={handleSaveBaseDirectory}
            disabled={selectedPath === null || !!searchQuery || !hasBaseDirectoryChanges || baseDirectoryMutation.isPending}
          >
            {baseDirectoryMutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        }
      >
        <div className="space-y-3">
          {/* Current base directory display */}
          <div className="flex items-center justify-between px-2 py-1.5 bg-muted/50 rounded-lg">
            <span className="text-xs text-muted-foreground">Current</span>
            <span className="text-xs font-mono text-foreground truncate max-w-[200px]">
              {info?.base_directory || '(unrestricted)'}
            </span>
          </div>

          {/* Search input with dropdown */}
          <div className="relative" ref={dropdownRef}>
            <div className="relative">
              <Icon
                icon={Search01Icon}
                size="md"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={inputRef}
                value={searchQuery || selectedPath || ''}
                onChange={(e) => handleSearchChange(e.target.value)}
                onFocus={() => {
                  if (!searchQuery && !selectedPath) {
                    searchDirectories('')
                    setShowDropdown(true)
                  } else if (!!searchQuery) {
                    setShowDropdown(true)
                  }
                }}
                placeholder="Type a path or search directories..."
                className="pl-8 pr-8"
              />
              {(searchQuery || selectedPath) && (
                <button
                  onClick={() => {
                    setSearchQuery('')
                    setSelectedPath(info?.base_directory || '')
                    setSearchResults([])
                    setShowDropdown(false)
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
                </button>
              )}
            </div>

            {/* Search results dropdown */}
            {showDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-popover border border-border rounded-lg shadow-lg h-48">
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
                        <HugeiconsIcon icon={Folder01Icon} className="size-3.5 text-muted-foreground shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium truncate">{entry.name}</div>
                          <div className="text-[10px] text-muted-foreground truncate">{entry.path}</div>
                        </div>
                        {selectedPath === entry.path && (
                          <HugeiconsIcon icon={CheckIcon} className="size-3.5 text-primary shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2">
            {info?.base_directory && (
              <Button
                variant="outline"
                onClick={handleClearBaseDirectory}
                disabled={baseDirectoryMutation.isPending}
                className="flex-1"
              >
                Clear
              </Button>
            )}
          </div>

          {/* Info section */}
          <div className="text-[10px] text-muted-foreground/70 space-y-1">
            <p>• Non-admin users will be restricted to this directory</p>
            <p>• Admin users can access any path on the filesystem</p>
            <p>• Leave empty to allow unrestricted access</p>
          </div>
        </div>
      </DialogSection>
    </div>
  )
}
