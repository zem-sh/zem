import { useEffect, useRef } from 'react'
import { useActionStore } from '@/store/action-store'
import { useConnectionStore } from '@/store/connection-store'
import { AddonActionItem } from '@/components/addon-action-item'
import { cn } from '@/lib/utils'

interface Props { className?: string }

export function TabbarActions({ className }: Props) {
  const { tabBarItems, loadSettings } = useActionStore()
  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  useEffect(() => {
    const handler = () => { loadSettings() }
    window.addEventListener('action_positions_changed', handler)
    return () => window.removeEventListener('action_positions_changed', handler)
  }, [loadSettings])

  if (tabBarItems.length === 0) return null

  return (
    <div className={cn("flex items-center gap-1", className)}>
      {tabBarItems.map(item => (
        <AddonActionItem key={`${item.addon_id}::${item.item_id}`} item={item} size="md" />
      ))}
    </div>
  )
}
