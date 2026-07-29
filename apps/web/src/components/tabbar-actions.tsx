import { useEffect, useRef } from 'react'
import { useActionStore } from '@/store/action-store'
import { useConnectionStore } from '@/store/connection-store'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import { useToast } from './toast-provider'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import type { EffectiveActionPosition } from '@/lib/api'

interface Props { className?: string }

function ActionButton({ item }: { item: EffectiveActionPosition }) {
  const { showToast } = useToast()
  const handleClick = async () => {
    try {
      const { commandApi } = await import('@/lib/api')
      const result = await commandApi.run(item.item_id, { addon: item.addon_id })
      if (result.error) showToast({ title: 'Command failed', description: result.error, status: 'error' })
    } catch (e: any) {
      showToast({ title: 'Command failed', description: e?.message || 'Failed to execute command', status: 'error' })
    }
  }

  return (
    <Button
      onClick={(e) => { e.stopPropagation(); handleClick() }}
      variant="ghost" size="icon-xs"
      title={item.description || item.title || item.item_id}
    >
      <span className="text-xs">
        {renderIconOrEmoji(item.icon, item.title?.charAt(0) || item.item_id.charAt(0), 'text-xs')}
      </span>
    </Button>
  )
}

export function TabbarActions({ className }: Props) {
  const { tabBarItems, loadSettings } = useActionStore()
  const activeWorkspace = useConnectionStore(s => s.activeWorkspace)
  const loadedRef = useRef<number | null>(null)
  const workspaceId = activeWorkspace?.workspaceId

  useEffect(() => {
    if (workspaceId && loadedRef.current !== workspaceId) {
      loadedRef.current = workspaceId
      loadSettings(workspaceId)
    }
  }, [workspaceId, loadSettings])

  useEffect(() => {
    const handler = () => { if (workspaceId) loadSettings(workspaceId) }
    window.addEventListener('action_positions_changed', handler)
    return () => window.removeEventListener('action_positions_changed', handler)
  }, [workspaceId, loadSettings])

  if (tabBarItems.length === 0) return null

  return (
    <div className={cn("flex items-center gap-1", className)}>
      {tabBarItems.map(item => (
        <ActionButton key={`${item.addon_id}::${item.item_id}`} item={item} />
      ))}
    </div>
  )
}
