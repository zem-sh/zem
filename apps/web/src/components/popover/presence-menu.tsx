import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Plus, Search, Trash2, Users } from 'lucide-react'
import { Popover, PopoverArrow, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { ScrollFade } from '../scroll-fade'
import { adminApi, workspaceApi, type AdminUser } from '@/lib/api'
import { useAddWorkspaceUser, useRemoveWorkspaceUser } from '@/lib/queries'
import { useConnectionStore } from '@/store/connection-store'
import { usePresenceStore, type PresenceUser } from '@/store/presence-store'
import { getCurrentUserUuid } from '@/lib/api-client'
import { useToast } from '@/components/toast-provider'

const roleLabel: Record<string, string> = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
}

const roleColor: Record<string, string> = {
  owner: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  editor: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  viewer: 'bg-foreground/10 text-muted-foreground',
}

function UserAvatar({ username, online }: { username: string; online: boolean }) {
  const initial = username.charAt(0).toUpperCase() || '?'
  return (
    <Avatar size="sm" className="size-6">
      <AvatarFallback className="bg-foreground/10 text-[10px] font-semibold text-foreground">
        {initial}
      </AvatarFallback>
      {online ? (
        <AvatarBadge className="bg-emerald-500 ring-secondary" />
      ) : (
        <AvatarBadge className="bg-muted-foreground/30 ring-secondary" />
      )}
    </Avatar>
  )
}

export function PresenceMenu() {
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const { users, setUsers, reset } = usePresenceStore()
  const { showToast } = useToast()
  const workspaceId = activeWorkspace?.workspaceId
  const canManageMembers = activeWorkspace?.role === 'owner'
  const currentUuid = getCurrentUserUuid()

  const [addMemberOpen, setAddMemberOpen] = useState(false)
  const [userSearch, setUserSearch] = useState('')
  const [newUserRole, setNewUserRole] = useState('editor')

  const { data } = useQuery({
    queryKey: ['workspace-users', workspaceId],
    queryFn: () => workspaceApi.listUsers(workspaceId!),
    enabled: !!workspaceId,
    staleTime: 30_000,
  })

  // The directory is useful for owners on servers where the admin user list is
  // available. The manual ID field below keeps member management usable when
  // that server-level directory is restricted.
  const { data: allUsers = [] } = useQuery({
    queryKey: ['admin-users-for-presence-menu'],
    queryFn: () => adminApi.listUsers(),
    enabled: !!workspaceId && canManageMembers && addMemberOpen,
    staleTime: 30_000,
    retry: false,
  })

  const addUser = useAddWorkspaceUser()
  const removeUser = useRemoveWorkspaceUser()

  useEffect(() => {
    reset()
  }, [workspaceId, reset])

  useEffect(() => {
    if (data) {
      setUsers(data.map((u): PresenceUser => ({
        user_id: u.user_id,
        username: u.username,
        role: u.role,
        online: !!u.online,
      })))
    }
  }, [data, setUsers])

  const sorted = useMemo(() => {
    const onlineUsers = users.filter(u => u.online)
    const self = onlineUsers.filter(u => u.user_id === currentUuid)
    const rest = onlineUsers.filter(u => u.user_id !== currentUuid)
    const offline = users.filter(u => !u.online)
    return [...self, ...rest, ...offline]
  }, [users, currentUuid])

  const onlineCount = users.filter(u => u.online).length
  const onlineSorted = sorted.filter(u => u.online)
  const memberIds = useMemo(() => new Set(users.map(u => u.user_id)), [users])

  const filteredDirectoryUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase()
    return (allUsers as AdminUser[])
      .filter(user => !memberIds.has(user.uuid))
      .filter(user => !query || user.username.toLowerCase().includes(query) || user.uuid.toLowerCase().includes(query))
      .slice(0, 8)
  }, [allUsers, memberIds, userSearch])

  const resetAddForm = () => {
    setUserSearch('')
    setNewUserRole('editor')
  }

  const handleAddUser = (userId: string) => {
    const normalizedId = userId.trim()
    if (!workspaceId || !normalizedId || memberIds.has(normalizedId)) return

    addUser.mutate(
      { id: workspaceId, userId: normalizedId, role: newUserRole },
      {
        onSuccess: () => {
          resetAddForm()
          showToast({ title: 'User added to workspace', status: 'success' })
        },
        onError: (error: Error) => {
          showToast({ title: 'Failed to add user', description: error.message, status: 'error' })
        },
      },
    )
  }

  const handleRoleChange = (user: PresenceUser, role: string) => {
    if (!workspaceId || user.user_id === currentUuid || user.role === role || user.role === 'owner') return

    addUser.mutate(
      { id: workspaceId, userId: user.user_id, role },
      {
        onSuccess: () => showToast({ title: 'Member role updated', status: 'success' }),
        onError: (error: Error) => {
          showToast({ title: 'Failed to update role', description: error.message, status: 'error' })
        },
      },
    )
  }

  const handleRemoveUser = (user: PresenceUser) => {
    if (!workspaceId || user.user_id === currentUuid || user.role === 'owner') return

    removeUser.mutate(
      { id: workspaceId, userId: user.user_id },
      {
        onSuccess: () => showToast({ title: 'User removed from workspace', status: 'success' }),
        onError: (error: Error) => {
          showToast({ title: 'Failed to remove user', description: error.message, status: 'error' })
        },
      },
    )
  }

  if (!workspaceId) return null

  return (
    <Popover
      onOpenChange={open => {
        if (open) {
          setAddMemberOpen(false)
          resetAddForm()
        }
      }}
    >
      <PopoverTrigger render={<Button size="icon-lg" variant="ghost" className="w-auto px-1.5" title="Workspace members" />}>
        {onlineSorted.length > 0 ? (
          <AvatarGroup className="pr-0.5">
            {onlineSorted.slice(0, 3).map(u => (
              <Avatar key={u.user_id} size="sm" className="size-6">
                <AvatarFallback className="bg-foreground/10 text-[10px] font-semibold text-foreground">
                  {u.username.charAt(0).toUpperCase() || '?'}
                </AvatarFallback>
                <AvatarBadge className="bg-emerald-500 ring-secondary" />
              </Avatar>
            ))}
            {onlineSorted.length > 3 && (
              <AvatarGroupCount className="bg-foreground/10 text-[10px] font-medium text-foreground">
                +{onlineSorted.length - 3}
              </AvatarGroupCount>
            )}
          </AvatarGroup>
        ) : (
          <Users strokeWidth={2.5} className="size-4" />
        )}
      </PopoverTrigger>
      <PopoverContent side="top" align="center" sideOffset={10} className="flex h-60 w-72 flex-col gap-0 p-0">
        <PopoverArrow className="top-auto -bottom-2 border-t-0 border-r border-b" />
        {!addMemberOpen ? (
          <>
            <PopoverHeader className="flex-row items-center justify-between border-b border-border p-2 ">
              <div className="min-w-0">
                <PopoverTitle>Workspace Members</PopoverTitle>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {onlineCount} online · {users.length} member{users.length === 1 ? '' : 's'}
                </p>
              </div>
              {canManageMembers && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    resetAddForm()
                    setAddMemberOpen(true)
                  }}
                  aria-label="Add workspace member"
                  title="Add member"
                >
                  <Plus className="size-4.5" />
                </Button>
              )}
            </PopoverHeader>
          </>
        ) : (
          <>
            <PopoverHeader className="flex-row items-center gap-2 border-b border-border px-3 py-2.5">
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 shrink-0"
                onClick={() => {
                  resetAddForm()
                  setAddMemberOpen(false)
                }}
                aria-label="Back to workspace members"
                title="Back to workspace members"
              >
                <ArrowLeft className="size-3.5" />
              </Button>
              <div className="min-w-0 flex-1">
                <PopoverTitle>New member</PopoverTitle>
              </div>
              <Button
                size="sm"
                className="h-7 shrink-0 text-[11px]"
                onClick={() => handleAddUser(userSearch)}
                disabled={addUser.isPending || !userSearch.trim() || memberIds.has(userSearch.trim())}
              >
                <Plus className='size-3.5' />
                {addUser.isPending ? 'Adding…' : 'Add'}
              </Button>
            </PopoverHeader>

            <div className="flex min-h-0 flex-1 flex-col gap-2.5 bg-background/35 p-2.5">
              <div className="flex shrink-0 gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={userSearch}
                    onChange={e => setUserSearch(e.target.value)}
                    placeholder="Search username or paste user ID"
                    className=" pl-4 text-[11px]"
                    disabled={addUser.isPending}
                    autoFocus
                  />
                </div>
                <Select value={newUserRole} onValueChange={value => setNewUserRole(value as string)} disabled={addUser.isPending}>
                  <SelectTrigger className="h-7 w-20 px-2 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="editor">Editor</SelectItem>
                    <SelectItem value="viewer">Viewer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {filteredDirectoryUsers.length > 0 && (
                <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
                  {filteredDirectoryUsers.map(user => (
                    <button
                      key={user.uuid}
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
                      onClick={() => handleAddUser(user.uuid)}
                      disabled={addUser.isPending}
                    >
                      <Avatar size="sm" className="size-5">
                        <AvatarFallback className="bg-foreground/10 text-[9px] font-semibold">{user.username.charAt(0).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 flex-1 truncate text-[11px]">{user.username}</span>
                      <span className="max-w-28 truncate font-mono text-[9px] text-muted-foreground">{user.uuid}</span>
                    </button>
                  ))}
                </div>
              )}
              <p className="shrink-0 text-[10px] leading-relaxed text-muted-foreground">
                Owners can add members and change editor/viewer access. Paste a user ID if the directory is unavailable.
              </p>
            </div>
          </>
        )}

        {!addMemberOpen && (
          <ScrollFade className="min-h-0 flex-1 space-y-0.5 p-1.5">
            {sorted.length === 0 ? (
              <div className="flex h-20 items-center justify-center text-sm text-muted-foreground">
                No users
              </div>
            ) : (
              sorted.map(u => (
                <div key={u.user_id} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/50">
                  <UserAvatar username={u.username} online={u.online} />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-sm',
                      u.user_id === currentUuid ? 'font-medium text-foreground' : 'text-foreground/90',
                      !u.online && 'opacity-50',
                    )}
                  >
                    {u.username}
                    {u.user_id === currentUuid && (
                      <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">(you)</span>
                    )}
                  </span>
                  {canManageMembers && u.role !== 'owner' && u.user_id !== currentUuid ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="size-6 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() => handleRemoveUser(u)}
                        disabled={removeUser.isPending}
                        aria-label={`Remove ${u.username}`}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                      <Select value={u.role} onValueChange={role => handleRoleChange(u, role as string)} disabled={addUser.isPending}>
                        <SelectTrigger className="py-0 px-2 text-xs ">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="editor">Editor</SelectItem>
                          <SelectItem value="viewer">Viewer</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <span className={cn('shrink-0  px-4 py-2 rounded-lg ', roleColor[u.role] ?? 'bg-input dark:bg-input/30 text-muted-foreground')}>
                      {roleLabel[u.role] ?? u.role}
                    </span>
                  )}
                </div>
              ))
            )}
          </ScrollFade>
        )}
      </PopoverContent>
    </Popover>
  )
}
