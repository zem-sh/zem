import { Bell, Chat, GitMerge, At, CheckCircle } from '@mynaui/icons-react'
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

interface Notification {
  id: string
  type: 'mention' | 'comment' | 'update' | 'merge'
  title: string
  description: string
  time: string
  read: boolean
}

const notifications: Notification[] = [
  {
    id: '1',
    type: 'mention',
    title: 'Mentioned you in a comment',
    description: 'on PR #142 — "Refactor auth flow"',
    time: '2m ago',
    read: false,
  },
  {
    id: '2',
    type: 'comment',
    title: 'New reply on your thread',
    description: 'Sara left feedback on the design spec',
    time: '18m ago',
    read: false,
  },
  {
    id: '3',
    type: 'update',
    title: 'Build succeeded',
    description: 'main #892 passed all checks',
    time: '1h ago',
    read: true,
  },
  {
    id: '4',
    type: 'merge',
    title: 'PR merged',
    description: '#138 "Add dark mode toggle" has been merged',
    time: '3h ago',
    read: true,
  },
  {
    id: '5',
    type: 'mention',
    title: 'Mentioned you in a review',
    description: 'on issue #207 — "Performance regression in dashboard"',
    time: '5h ago',
    read: true,
  },
  {
    id: '6',
    type: 'comment',
    title: 'Comment on your PR',
    description: 'Jake requested changes on #155',
    time: '6h ago',
    read: true,
  },
  {
    id: '7',
    type: 'update',
    title: 'Deploy completed',
    description: 'v2.4.1 rolled out to production',
    time: '8h ago',
    read: true,
  },
  {
    id: '8',
    type: 'merge',
    title: 'PR merged',
    description: '#149 "Update onboarding copy" has been merged',
    time: '12h ago',
    read: true,
  },
  {
    id: '9',
    type: 'comment',
    title: 'Thread resolved',
    description: 'Design review thread marked as resolved',
    time: '1d ago',
    read: true,
  },
  {
    id: '10',
    type: 'update',
    title: 'CI pipeline fixed',
    description: 'Flaky test in auth module has been quarantined',
    time: '1d ago',
    read: true,
  },
  {
    id: '11',
    type: 'mention',
    title: 'Mentioned in standup',
    description: 'Alex tagged you in the weekly sync notes',
    time: '2d ago',
    read: true,
  },
  {
    id: '12',
    type: 'merge',
    title: 'PR merged',
    description: '#131 "Migrate settings to new API" has been merged',
    time: '3d ago',
    read: true,
  },
]

const unreadCount = notifications.filter(n => !n.read).length

const iconMap = {
  mention: At,
  comment: Chat,
  update: CheckCircle,
  merge: GitMerge,
}

const iconColor = {
  mention: 'text-blue-400',
  comment: 'text-amber-400',
  update: 'text-emerald-400',
  merge: 'text-purple-400',
}

function NotificationItem({ notification }: { notification: Notification }) {
  const Icon = iconMap[notification.type]

  return (
    <button
      className={cn(
        'flex w-full items-start gap-3 rounded-lg p-2.5 text-left transition-colors hover:bg-foreground/5',
        !notification.read && 'bg-foreground/[0.03]'
      )}
    >
      <div className={cn('mt-0.5 shrink-0', iconColor[notification.type])}>
        <Icon strokeWidth={2} className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {notification.title}
          </span>
          {!notification.read && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {notification.description}
        </p>
      </div>
      <span className="shrink-0 text-[11px] text-muted-foreground">
        {notification.time}
      </span>
    </button>
  )
}

export function NotificationPopover() {
  return (
    <Popover>
      <PopoverTrigger render={<Button size="icon-lg" variant="ghost" />}>
        <div className="relative">
          <Bell strokeWidth={2.5} />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-white">
              {unreadCount}
            </span>
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={10}
        className="w-96 p-0 gap-0"
      >
        <PopoverArrow />
        <PopoverHeader className="flex-row items-center justify-between border-b border-border px-3 py-2.5">
          <PopoverTitle>Notifications</PopoverTitle>
          {unreadCount > 0 && (
            <button className="text-xs text-muted-foreground transition-colors hover:text-foreground">
              Mark all read
            </button>
          )}
        </PopoverHeader>

        <ScrollFade className="max-h-96 space-y-1.5 p-1.5">
          {notifications.map(n => (
            <NotificationItem key={n.id} notification={n} />
          ))}
        </ScrollFade>
      </PopoverContent>
    </Popover>
  )
}
