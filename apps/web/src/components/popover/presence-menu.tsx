import { useEffect, useMemo } from 'react'
import { Users } from '@mynaui/icons-react'
import { useQuery } from '@tanstack/react-query'
import {
  Popover,
  PopoverArrow,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
} from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { ScrollFade } from '../scroll-fade'
import { workspaceApi } from '@/lib/api'
import { useConnectionStore } from '@/store/connection-store'
import { usePresenceStore, type PresenceUser } from '@/store/presence-store'
import { getCurrentUserUuid } from '@/lib/api-client'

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
  const workspaceId = activeWorkspace?.workspaceId

  const { data } = useQuery({
    queryKey: ['workspace-users', workspaceId],
    queryFn: () => workspaceApi.listUsers(workspaceId!),
    enabled: !!workspaceId,
    staleTime: 30_000,
  })

  useEffect(() => {
    reset()
  }, [workspaceId])

  useEffect(() => {
    if (data) {
      setUsers(data.map((u): PresenceUser => ({
        user_id: u.user_id,
        username: u.username,
        role: u.role,
        online: !!u.online,
      })))
    }
  }, [data])

  const currentUuid = getCurrentUserUuid()

  const sorted = useMemo(() => {
    const onlineUsers = users.filter(u => u.online)
    const self = onlineUsers.filter(u => u.user_id === currentUuid)
    const rest = onlineUsers.filter(u => u.user_id !== currentUuid)
    const offline = users.filter(u => !u.online)
    return [...self, ...rest, ...offline]
  }, [users, currentUuid])

  const onlineCount = users.filter(u => u.online).length
  const onlineSorted = sorted.filter(u => u.online)

  if (!workspaceId) return null

  return (
    <Popover>
      <PopoverTrigger render={<Button size="icon-lg" variant="ghost" className="w-auto px-1.5" />}>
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
      <PopoverContent side="top" align="center" sideOffset={10} className="w-64 p-0 gap-0">
        <PopoverArrow />
        <PopoverHeader className="flex-row items-center justify-between border-b border-border px-3 py-2.5">
          <PopoverTitle>Active Users</PopoverTitle>
          <span className="text-[11px] text-muted-foreground">
            {onlineCount} online
          </span>
        </PopoverHeader>
        <ScrollFade className="max-h-72 space-y-0.5 p-1.5">
          {sorted.length === 0 ? (
            <div className="flex h-20 items-center justify-center text-sm text-muted-foreground">
              No users
            </div>
          ) : (
            sorted.map(u => (
              <div key={u.user_id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
                <UserAvatar username={u.username} online={u.online} />
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-sm',
                    u.user_id === currentUuid ? 'font-medium text-foreground' : 'text-foreground/90',
                    !u.online && 'opacity-50'
                  )}
                >
                  {u.username}
                  {u.user_id === currentUuid && (
                    <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">(you)</span>
                  )}
                </span>
                <span
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                    roleColor[u.role] ?? 'bg-foreground/10 text-muted-foreground'
                  )}
                >
                  {roleLabel[u.role] ?? u.role}
                </span>
              </div>
            ))
          )}
        </ScrollFade>
      </PopoverContent>
    </Popover>
  )
}
