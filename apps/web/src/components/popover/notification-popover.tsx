import { HugeiconsIcon } from '@hugeicons/react'
import { BellIcon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { ScrollFade } from '../scroll-fade'
import {
  Popover,
  PopoverArrow,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
} from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useNotifications, useMarkNotificationRead, useMarkAllNotificationsRead } from '@/lib/queries'
import { timeAgo, type Notification } from '@/lib/api'
import { resolvePaneIcon } from '@/lib/pane-icons'
import { DotmSquare17 } from '@/components/ui/dotm-square-17'
import { getCurrentUserUuid } from '@/lib/api-client'
import { useLayoutStore } from '@/store/layout-store'

const levelIcon: Record<string, string> = {
  info: 'nerd:info-circle',
  success: 'nerd:check-circle',
  warning: 'nerd:warning',
  error: 'nerd:xmark',
}

const levelColor: Record<string, string> = {
  info: 'text-blue-700 dark:text-blue-400',
  success: 'text-emerald-800 dark:text-emerald-400',
  warning: 'text-amber-800 dark:text-amber-400',
  error: 'text-red-700 dark:text-red-400',
}

function NotificationItem({ notification, onMarkRead, onAction }: {
  notification: Notification
  onMarkRead: (id: number) => void
  onAction: (notification: Notification) => void
}) {
  const iconKey = levelIcon[notification.level] ?? levelIcon.info
  const color = levelColor[notification.level] ?? levelColor.info
  const userUuid = getCurrentUserUuid()
  const readBy = typeof notification.read_by === 'string' ? JSON.parse(notification.read_by) : (notification.read_by ?? {})
  const isRead = readBy[userUuid] ?? false
  const nerdCode = resolvePaneIcon(iconKey)
  const hasAction = !!notification.action

  return (
    <button
      data-flash
      data-flash-action="click"
      data-flash-label={notification.title}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg p-2.5 text-left transition-colors hover:bg-foreground/5',
        !isRead && 'bg-foreground/[0.03]',
        hasAction && 'cursor-pointer'
      )}
      onClick={() => {
        if (!isRead) onMarkRead(notification.id)
        if (hasAction) onAction(notification)
      }}
    >
      {nerdCode && (
        <span className={cn('mt-0.5 shrink-0', color)} style={{ fontFamily: "'SymbolsNerdFontMono', monospace", fontSize: '1.125rem' }}>
          {nerdCode}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {notification.title}
          </span>
          {!isRead && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
          )}
        </div>
        {notification.body && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {notification.body}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[11px] text-muted-foreground">
          {timeAgo(notification.created_at)}
        </span>
        {notification.source && (
          <span className="text-[10px] text-muted-foreground">
            {notification.source}
          </span>
        )}
      </div>
    </button>
  )
}

export function NotificationPopover() {
  const { data: notifications = [], isLoading } = useNotifications()
  const markRead = useMarkNotificationRead()
  const markAllRead = useMarkAllNotificationsRead()
  const focusPaneById = useLayoutStore(s => s.focusPaneById)
  const [open, setOpen] = useState(false)

  const userUuid = getCurrentUserUuid()
  const unreadCount = notifications.filter(n => {
    const readBy = typeof n.read_by === 'string' ? JSON.parse(n.read_by) : (n.read_by ?? {})
    return !(readBy[userUuid]) && !n.silent
  }).length

  const handleAction = (notification: Notification) => {
    if (!notification.action) return
    try {
      const action = JSON.parse(notification.action)
      switch (action.type) {
        case 'pane:open':
          if (action.pane_id) focusPaneById(action.pane_id)
          break
        case 'task:run':
          if (action.session_id && action.run_id) {
            window.dispatchEvent(new CustomEvent('task:open-run', {
              detail: { sessionId: action.session_id, runId: action.run_id },
            }))
          }
          break
      }
    } catch { }
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="icon-lg" variant="ghost" aria-label="Notifications" />}>
        <div className="relative">
          <HugeiconsIcon icon={BellIcon} strokeWidth={2.5} />
          {unreadCount > 0 && (
            <span className="absolute -top-2 -right-2 flex size-4.5 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
              {unreadCount}
            </span>
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={10}
        className="w-86 h-80 p-0 gap-0"
      >
        <PopoverArrow />
        <PopoverHeader className="flex-row items-center justify-between border-b border-border px-3 py-2.5">
          <PopoverTitle>Notifications</PopoverTitle>
          <button
            className="text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:pointer-events-none"
            disabled={unreadCount === 0}
            data-flash
            data-flash-action="click"
            data-flash-label="Mark all read"
            onClick={() => markAllRead.mutate()}
          >
            Mark all read
          </button>
        </PopoverHeader>

        <ScrollFade className="flex-1 overflow-y-auto space-y-1.5 p-1.5">
          {isLoading ? (
            <div className="flex h-full items-center justify-center">
              <DotmSquare17 size={24} dotSize={4} />
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No notifications
            </div>
          ) : (
            notifications.map(n => (
              <NotificationItem
                key={n.id}
                notification={n}
                onMarkRead={(id) => markRead.mutate(id)}
                onAction={handleAction}
              />
            ))
          )}
        </ScrollFade>
      </PopoverContent>
    </Popover>
  )
}
