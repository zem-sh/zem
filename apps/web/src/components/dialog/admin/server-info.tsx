import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DialogSection, DialogRow, DialogSeparator } from '../shared'
import { apiFetch, apiPut } from '@/lib/api-client'
import { addonQuery, adminApi, layoutApi } from '@/lib/api'
import { useToast } from '@/components/toast-provider'
import { Cancel01Icon, CheckIcon, Folder01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { useRef, useEffect, useCallback } from 'react'
import { Icon, Input, Button, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@zem-sh/ui'
import { LoadingIndicator } from '@/components/loading-indicator'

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

  const { data: defaultLayout } = useQuery({
    queryKey: ['admin-default-layout'],
    queryFn: () => adminApi.getDefaultLayout(),
    staleTime: 30_000,
  })

  const { data: layoutEngines = [] } = useQuery({
    queryKey: ['layout-engines'],
    queryFn: () => layoutApi.engines(),
    staleTime: 60_000,
  })

  const defaultLayoutMutation = useMutation({
    mutationFn: (layoutType: string) => adminApi.setDefaultLayout(layoutType),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-default-layout'] })
    },
  })

  const currentDefaultLayout = defaultLayout?.layout_type ?? 'tiling'
  const engineLabel = (id: string) => layoutEngines.find(e => e.id === id)?.name ?? id
  // Keep a stored layout selectable-by-display even when its add-on is not
  // loaded: the server returns it verbatim so it does not silently revert.
  const engineOptions = [
    ...layoutEngines.map(e => ({ id: e.id, name: e.name, unavailable: false })),
    ...(layoutEngines.length > 0 && !layoutEngines.some(e => e.id === currentDefaultLayout)
      ? [{ id: currentDefaultLayout, name: engineLabel(currentDefaultLayout), unavailable: true }]
      : []),
  ]

  const handleDefaultLayoutChange = async (layoutType: string) => {
    try {
      await defaultLayoutMutation.mutateAsync(layoutType)
      showToast({
        title: 'Default layout updated',
        description: `New tabs will start on ${engineLabel(layoutType)}`,
        status: 'success',
      })
    } catch (e: any) {
      showToast({
        title: 'Failed to update default layout',
        description: e?.message || 'Could not update the default layout',
        status: 'error',
      })
    }
  }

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
    <>
      <DialogSection title="SERVER INFO" itemId="admin-server-info" firstSection loading={isLoading}>
        {!info ? null : (
          <div>
            {[
              { label: 'Version', value: info.version },
              { label: 'Uptime', value: info.uptime },
              { label: 'Platform', value: info.platform },
              { label: 'PID', value: String(info.pid) },
              { label: 'Address', value: info.address },
              { label: 'Data Directory', value: info.data_dir },
            ].map((item, index) => (
              <div key={item.label}>
                {index > 0 && <DialogSeparator />}
                <DialogRow
                  label={item.label}
                  itemId={`admin-info-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  <span className="text-xs font-mono text-foreground">{item.value}</span>
                </DialogRow>
              </div>
            ))}
          </div>
        )}
      </DialogSection>

      <DialogSection
        title="DEFAULT LAYOUT"
        itemId="admin-default-layout"
        description="Layout engine new tabs start on."
      >
        <DialogRow
          label="Layout"
          itemId="admin-default-layout-select"
          description="Used for new tabs, including a new session's first tab"
        >
          <Select
            value={currentDefaultLayout}
            onValueChange={handleDefaultLayoutChange}
            disabled={!defaultLayout || defaultLayoutMutation.isPending}
          >
            <SelectTrigger className="w-45">
              <SelectValue>
                {engineLabel(currentDefaultLayout)}
                {defaultLayout && !defaultLayout.available ? ' (unavailable)' : ''}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {engineOptions.map(option => (
                  <SelectItem key={option.id} value={option.id} disabled={option.unavailable}>
                    {option.unavailable ? `${option.name} (unavailable)` : option.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </DialogRow>
      </DialogSection>

      <DialogSection
        title="BASE DIRECTORY"
        itemId="admin-base-directory"
        description="Restrict server file operations to a specific directory. Admin users can bypass this restriction."
        actions={
          <Button
            variant="outline"
            onClick={handleSaveBaseDirectory}
            disabled={selectedPath === null || !!searchQuery || !hasBaseDirectoryChanges || baseDirectoryMutation.isPending}
          >
            {baseDirectoryMutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        }
      >
        <div className="space-y-2">
          {/* Current base directory display */}
          <DialogRow
            label="Current"
            itemId="admin-base-directory-current"
            description="The directory server file operations are restricted to"
          >
            <span className="text-xs font-mono text-foreground truncate max-w-[200px]">
              {info?.base_directory || '(unrestricted)'}
            </span>
          </DialogRow>

          {/* Search input with dropdown */}
          <div className="relative" ref={dropdownRef}>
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
              startAddon={<Icon icon={Search01Icon} />}
              endAddon={
                (searchQuery || selectedPath) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      setSelectedPath(info?.base_directory || '')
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

            {/* Search results dropdown */}
            {showDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-popover rounded-lg shadow-md ring-1 ring-foreground/10 h-48 overflow-hidden">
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
                          "w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-accent transition-colors",
                          selectedPath === entry.path && "bg-accent"
                        )}
                      >
                        <Icon icon={Folder01Icon} size="md" className="text-muted-foreground shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium truncate">{entry.name}</div>
                          <div className="text-[10px] text-muted-foreground truncate">{entry.path}</div>
                        </div>
                        {selectedPath === entry.path && (
                          <Icon icon={CheckIcon} size="md" className="text-primary shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action buttons */}
          {info?.base_directory && (
            <Button
              variant="secondary"
              onClick={handleClearBaseDirectory}
              disabled={baseDirectoryMutation.isPending}
              className="w-full"
            >
              Clear
            </Button>
          )}

          {/* Info section */}
          <div className="space-y-1 rounded-lg bg-muted p-2 text-[10px] text-muted-foreground">
            <p>• Non-admin users will be restricted to this directory</p>
            <p>• Admin users can access any path on the filesystem</p>
            <p>• Leave empty to allow unrestricted access</p>
          </div>
        </div>
      </DialogSection>
    </>
  )
}
