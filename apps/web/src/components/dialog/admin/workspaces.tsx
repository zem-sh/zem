import { useState, useRef, useEffect, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { adminApi, workspaceApi, type AdminUser } from '@/lib/api'
import { apiFetch, addonCommand } from '@/lib/api-client'
import { SettingsSection, SettingsSeparator } from '../settings/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Search, Folder, Check, X, Lock, Unlock, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'
import { LoadingIndicator } from '@/components/loading-indicator'
import { useToast } from '@/components/toast-provider'
import { useQueryClient } from '@tanstack/react-query'
import { useWorkspaces, useWorkspace, useRenameWorkspace, useSetWorkspaceBaseDirectory, useLockWorkspace, useUnlockWorkspace, useWorkspaceUsers, useAddWorkspaceUser, useRemoveWorkspaceUser } from '@/lib/queries'

interface DirHit {
  name: string
  path: string
}

interface WorkspacesPanelProps {
  initialWorkspaceId?: number
}

export function WorkspacesPanel({ initialWorkspaceId }: WorkspacesPanelProps) {
  const { showToast } = useToast()
  const qc = useQueryClient()

  const { data: workspaces = [], isLoading } = useWorkspaces()
  const [selectedId, setSelectedId] = useState<number | null>(initialWorkspaceId ?? null)

  useEffect(() => {
    if (workspaces.length > 0 && !selectedId) {
      setSelectedId(workspaces[0].id)
    }
  }, [workspaces])

  const selectedWs = workspaces.find((w: any) => w.id === selectedId)
  const { data: wsDetail } = useWorkspace(selectedId ?? undefined)

  const rename = useRenameWorkspace()
  const setBaseDir = useSetWorkspaceBaseDirectory()
  const lockWs = useLockWorkspace()
  const unlockWs = useUnlockWorkspace()
  const { data: users = [] } = useWorkspaceUsers(selectedId ?? undefined)
  const addUser = useAddWorkspaceUser()
  const removeUser = useRemoveWorkspaceUser()

  const { data: allUsers = [] } = useQuery({
    queryKey: ['admin-users-for-workspace'],
    queryFn: () => adminApi.listUsers(),
  })

  const userMap = Object.fromEntries(
    (allUsers as AdminUser[]).map((u: AdminUser) => [u.uuid, u])
  )

  // ─── Name editing ──────────────────────────────────────────────────────────

  const [editingName, setEditingName] = useState(false)
  const [nameValue, setNameValue] = useState('')
  const nameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setEditingName(false)
    setNameValue('')
    setSelectedPath(null)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
    setAddUserOpen(false)
    setUserSearchQuery('')
  }, [selectedId])

  useEffect(() => {
    if (editingName && nameInputRef.current) {
      nameInputRef.current.focus()
      nameInputRef.current.select()
    }
  }, [editingName])

  // ─── Base directory search ────────────────────────────────────────────────

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<DirHit[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [showDropdown, setShowDropdown] = useState(false)
  const dirDropdownRef = useRef<HTMLDivElement>(null)
  const dirSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (wsDetail?.base_directory) {
      setSelectedPath(wsDetail.base_directory)
    } else {
      setSelectedPath(null)
    }
  }, [wsDetail?.base_directory])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dirDropdownRef.current && !dirDropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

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
    setSelectedPath(value)
    if (dirSearchTimeoutRef.current) clearTimeout(dirSearchTimeoutRef.current)
    dirSearchTimeoutRef.current = setTimeout(() => searchDirectories(value), 100)
  }

  const handleSelectDirectory = (path: string) => {
    setSelectedPath(path)
    setSearchQuery('')
    setSearchResults([])
    setShowDropdown(false)
  }

  const hasBaseDirChanges = selectedPath !== (wsDetail?.base_directory || null)

  // ─── Add user ─────────────────────────────────────────────────────────────

  const [addUserOpen, setAddUserOpen] = useState(false)
  const [userSearchQuery, setUserSearchQuery] = useState('')
  const userSearchRef = useRef<HTMLInputElement>(null)

  const filteredUsers = (allUsers as AdminUser[]).filter((u: AdminUser) => {
    const searchLower = userSearchQuery.toLowerCase()
    return (
      (u.username.toLowerCase().includes(searchLower) || u.uuid.toLowerCase().includes(searchLower)) &&
      !users.some((wu: any) => wu.user_id === u.uuid)
    )
  })

  useEffect(() => {
    if (addUserOpen && userSearchRef.current) {
      setTimeout(() => userSearchRef.current?.focus(), 0)
    }
  }, [addUserOpen])

  // ─── Handlers ─────────────────────────────────────────────────────────────

  const handleRename = async () => {
    if (!selectedId || !nameValue.trim()) return
    rename.mutate({ id: selectedId, name: nameValue.trim() }, {
      onSuccess: () => {
        setEditingName(false)
        showToast({ title: 'Workspace renamed', status: 'success' })
      },
      onError: (e: any) => {
        showToast({ title: 'Failed to rename', description: e?.message, status: 'error' })
      },
    })
  }

  const handleSaveBaseDirectory = async () => {
    if (!selectedId) return
    setBaseDir.mutate({ id: selectedId, baseDirectory: selectedPath }, {
      onSuccess: () => {
        showToast({ title: 'Base directory updated', status: 'success' })
      },
      onError: (e: any) => {
        showToast({ title: 'Failed to update base directory', description: e?.message, status: 'error' })
      },
    })
  }

  const handleToggleLock = async () => {
    if (!selectedId) return
    if (wsDetail?.locked) {
      unlockWs.mutate(selectedId, {
        onSuccess: () => showToast({ title: 'Workspace unlocked', status: 'success' }),
        onError: (e: any) => showToast({ title: 'Failed to unlock', description: e?.message, status: 'error' }),
      })
    } else {
      lockWs.mutate(selectedId, {
        onSuccess: () => showToast({ title: 'Workspace locked', status: 'success' }),
        onError: (e: any) => showToast({ title: 'Failed to lock', description: e?.message, status: 'error' }),
      })
    }
  }

  const handleAddUser = async (userId: string, role: string) => {
    if (!selectedId) return
    addUser.mutate({ id: selectedId, userId, role }, {
      onSuccess: () => {
        setAddUserOpen(false)
        setUserSearchQuery('')
        showToast({ title: 'User added to workspace', status: 'success' })
      },
      onError: (e: any) => {
        showToast({ title: 'Failed to add user', description: e?.message, status: 'error' })
      },
    })
  }

  const handleRemoveUser = async (userId: string) => {
    if (!selectedId) return
    removeUser.mutate({ id: selectedId, userId }, {
      onSuccess: () => {
        showToast({ title: 'User removed from workspace', status: 'success' })
      },
      onError: (e: any) => {
        showToast({ title: 'Failed to remove user', description: e?.message, status: 'error' })
      },
    })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingIndicator size="lg" />
      </div>
    )
  }

  if (workspaces.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-2">
        <p className="text-xs text-muted-foreground">No workspaces found.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      {/* Workspace tab bar */}
      <div className="flex gap-0.5 px-3 pt-3 overflow-x-auto shrink-0 border-b border-border">
        {workspaces.map((ws: any) => (
          <button
            key={ws.id}
            onClick={() => setSelectedId(ws.id)}
            className={cn(
              "text-xs px-3 py-1.5 rounded-t-md transition-colors whitespace-nowrap cursor-pointer",
              selectedId === ws.id
                ? "bg-card text-foreground font-medium border border-border border-b-transparent -mb-px"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {ws.name}
            {ws.locked && <Lock className="size-2.5 inline ml-1" />}
          </button>
        ))}
      </div>

      {/* Settings content */}
      {selectedWs && (
        <div className="flex-1 overflow-auto p-3 space-y-4">
          {/* Name */}
          <SettingsSection
            title="NAME"
            actions={
              editingName ? (
                <>
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setEditingName(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" className="h-7 text-xs" onClick={handleRename} disabled={!nameValue.trim() || rename.isPending}>
                    {rename.isPending ? 'Saving...' : 'Save'}
                  </Button>
                </>
              ) : (
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setNameValue(selectedWs.name); setEditingName(true) }}>
                  Edit
                </Button>
              )
            }
          >
            {editingName ? (
              <Input ref={nameInputRef} value={nameValue} onChange={(e) => setNameValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleRename() }} />
            ) : (
              <div className="px-2 py-1.5 text-xs">{selectedWs.name}</div>
            )}
          </SettingsSection>

          {/* Base Directory */}
          <SettingsSection
            title="BASE DIRECTORY"
            description="Restrict this workspace's file operations to a specific directory."
            actions={
              <Button
                size="sm"
                className="h-7 text-xs"
                onClick={handleSaveBaseDirectory}
                disabled={!hasBaseDirChanges || setBaseDir.isPending}
              >
                {setBaseDir.isPending ? 'Saving...' : 'Save'}
              </Button>
            }
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between px-2 py-1.5 bg-muted/50 rounded-lg">
                <span className="text-xs text-muted-foreground">Current</span>
                <span className="text-xs font-mono text-foreground truncate max-w-[200px]">
                  {wsDetail?.base_directory || '(unrestricted)'}
                </span>
              </div>
              <div className="relative" ref={dirDropdownRef}>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <Input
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
                        setSelectedPath(wsDetail?.base_directory || null)
                        setSearchResults([])
                        setShowDropdown(false)
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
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
                  </div>
                )}
              </div>
              <div className="text-[10px] text-muted-foreground/70 space-y-1">
                <p>• Users without Manage permission will be restricted to this directory</p>
                <p>• Leave empty to allow unrestricted access</p>
              </div>
            </div>
          </SettingsSection>

          {/* Lock/Unlock */}
          <SettingsSection title="ACCESS">
            <div className="flex items-center justify-between px-2 py-1.5">
              <div className="flex items-center gap-2">
                {wsDetail?.locked ? (
                  <Lock className="size-4 text-destructive" />
                ) : (
                  <Unlock className="size-4 text-muted-foreground" />
                )}
                <span className="text-xs">{wsDetail?.locked ? 'Locked' : 'Unlocked'}</span>
              </div>
              <Button
                variant={wsDetail?.locked ? 'outline' : 'default'}
                size="sm"
                className="h-7 text-xs"
                onClick={handleToggleLock}
                disabled={lockWs.isPending || unlockWs.isPending}
              >
                {wsDetail?.locked ? 'Unlock' : 'Lock'}
              </Button>
            </div>
            {wsDetail?.locked && (
              <p className="text-[10px] text-destructive/70 px-2 pb-1">
                Locked workspaces restrict configuration changes. Only users with Manage permission can unlock.
              </p>
            )}
          </SettingsSection>

          {/* Users */}
          <SettingsSection
            title="USERS"
            actions={
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setAddUserOpen(true)}>
                Add User
              </Button>
            }
          >
            {users.length === 0 ? (
              <p className="text-xs text-muted-foreground p-2">No users added.</p>
            ) : (
              <div>
                <div className="flex items-center px-2 py-1 text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  <span className="flex-1">User</span>
                  <span className="w-20">Role</span>
                  <span className="w-8" />
                </div>
                {users.map((wu: any, i: number) => {
                  const au = userMap[wu.user_id] as AdminUser | undefined
                  return (
                    <div key={wu.user_id}>
                      {i > 0 && <SettingsSeparator />}
                      <div className="flex items-center px-2 py-2">
                        <span className="flex-1 text-xs font-medium truncate">
                          {au?.username || wu.user_id.slice(0, 8) + '...'}
                        </span>
                        <span className="w-20 text-xs text-muted-foreground capitalize">{wu.role}</span>
                        <span className="w-8 flex justify-end">
                          {wu.role !== 'owner' && (
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => handleRemoveUser(wu.user_id)}
                              disabled={removeUser.isPending}
                            >
                              <Trash2 className="size-3 text-destructive" />
                            </Button>
                          )}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </SettingsSection>

          {/* Add User popover */}
          {addUserOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60" onClick={() => setAddUserOpen(false)}>
              <div className="bg-popover border border-border rounded-xl shadow-lg w-80 p-0 gap-0" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between border-b border-border p-2.5">
                  <span className="text-xs font-medium">Add User to Workspace</span>
                  <Button variant="ghost" size="icon-xs" onClick={() => { setAddUserOpen(false); setUserSearchQuery('') }}>
                    <X className="size-3.5" />
                  </Button>
                </div>
                <div className="p-2 space-y-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                    <Input
                      ref={userSearchRef}
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder="Search users..."
                      className="pl-8"
                    />
                  </div>
                  <div className="max-h-48 overflow-auto space-y-0.5">
                    {filteredUsers.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-4">No matching users found.</p>
                    ) : (
                      filteredUsers.slice(0, 10).map((u: AdminUser) => (
                        <div key={u.uuid} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-accent transition-colors">
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-medium truncate">{u.username}</div>
                            <div className="text-[10px] text-muted-foreground truncate font-mono">{u.uuid}</div>
                          </div>
                          <Select defaultValue="editor" onValueChange={(role: string) => handleAddUser(u.uuid, role)}>
                            <SelectTrigger className="h-7 w-24 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="editor">Editor</SelectItem>
                              <SelectItem value="viewer">Viewer</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
