import { useState, useEffect, useCallback } from 'react'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select'
import { cn } from '@/lib/utils'
import { useToast } from './toast-provider'
import { useConnectionStore } from '@/store/connection-store'
import { isCommandReadOnly } from '@/lib/api-client'
import type { EffectiveActionPosition } from '@/lib/api'

interface StatusViewElement {
  type: string
  value: string
  color: string
}

interface StatusBadge {
  value: string
  color: string
}

interface StatusAction {
  type: 'click' | 'select'
  command: string
  current_value?: string
  options?: Array<{ value: string; label: string }>
}

interface StatusData {
  view: StatusViewElement[]
  badge?: StatusBadge
  action?: StatusAction
}

export function AddonActionItem({ item }: { item: EffectiveActionPosition }) {
  const { showToast } = useToast()
  const [statusData, setStatusData] = useState<StatusData | null>(null)
  const [loading, setLoading] = useState(true)

  const loadAddonAction = useCallback(async () => {
    try {
      const { addonApi } = await import('@/lib/api')
      const action = await addonApi.getAction(item.addon_id, item.item_id)

      if (action) {
        setStatusData({
          view: action.view || [],
          badge: action.badge || undefined,
          action: action.ui_action || undefined,
        })
      }
    } catch {
    } finally {
      setLoading(false)
    }
  }, [item.addon_id, item.item_id])

  useEffect(() => {
    loadAddonAction()
  }, [loadAddonAction])

  useEffect(() => {
    const handler = (e: Event) => {
      const payload = (e as CustomEvent).detail
      if (payload?.addon_id === item.addon_id && payload?.action_id === item.item_id) {

        loadAddonAction()
      }
    }
    window.addEventListener('addon_action_updated', handler)
    return () => window.removeEventListener('addon_action_updated', handler)
  }, [item.addon_id, item.item_id, loadAddonAction])

  const handleClick = async () => {
    if (!statusData?.action || statusData.action.type !== 'click') return
    const state = useConnectionStore.getState()
    if (!state.canEdit && !(await isCommandReadOnly(item.addon_id, statusData.action.command))) {
      showToast({ title: 'Viewer users cannot run commands', status: 'error', duration: 5000 })
      return
    }
    try {
      const { commandApi } = await import('@/lib/api')
      const result = await commandApi.run(statusData.action.command, { addon: item.addon_id })
      if (!result.success && result.error) {
        showToast({ title: result.error, status: 'error', duration: 5000 })
      } else if (result.data?.open_pane) {
        window.dispatchEvent(new CustomEvent('pane:new-tile', { detail: { kind: result.data.open_pane } }))
      }
    } catch (e) {
      showToast({ title: String(e), status: 'error', duration: 5000 })
    }
  }

  const handleSelect = async (value: string) => {
    if (!statusData?.action || statusData.action.type !== 'select') return
    const state = useConnectionStore.getState()
    if (!state.canEdit && !(await isCommandReadOnly(item.addon_id, statusData.action.command))) {
      showToast({ title: 'Viewer users cannot run commands', status: 'error', duration: 5000 })
      return
    }
    try {
      const { commandApi } = await import('@/lib/api')
      const result = await commandApi.run(statusData.action.command, {
        addon: item.addon_id,
        params: JSON.stringify({ format: value }),
      })
      if (!result.success && result.error) {
        showToast({ title: 'Checkout Branch Error', description: result.error, status: 'error', duration: 5000 })
      }
    } catch (e) {
      showToast({ title: String(e), status: 'error', duration: 5000 })
    }
  }

  const renderViewElement = (element: StatusViewElement, index: number) => {
    if (element.type === 'icon') {
      return (
        <span key={index} style={{ color: element.color || undefined }} className="inline-flex">
          {renderIconOrEmoji(element.value, null, 'size-3')}
        </span>
      )
    }

    if (element.value.startsWith('emoji:')) {
      const emoji = element.value.slice(6)
      return (
        <span key={index} className="text-[11px]" style={{ color: element.color || undefined }}>
          {emoji}
        </span>
      )
    }

    if (element.type === 'separator') {
      return <span key={index} className="text-border text-[11px]">|</span>
    }

    return (
      <span key={index} className="text-[11px]" style={{ color: element.color || undefined }}>
        {element.value}
      </span>
    )
  }

  if (loading || !statusData) return null

  const isClickable = statusData.action?.type === 'click'
  const isSelect = statusData.action?.type === 'select'

  if (isSelect && statusData.action?.options) {
    return (
      <Select
        value={statusData.action.current_value || ''}
        onValueChange={(val) => handleSelect(String(val))}
      >
        <SelectTrigger size="sm" className="py-0 px-0 border-none bg-transparent hover:bg-accent/20 min-w-0 gap-1 text-[11px]" style={{ height: 'auto', minHeight: 0 }}>
          <div className="flex items-center gap-1">
            {statusData.view.map((element, i) => renderViewElement(element, i))}
          </div>
        </SelectTrigger>
        <SelectContent>
          {statusData.action.options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  if (statusData.view.length > 0 || statusData.badge) {
    return (
      <div
        className={cn("flex items-center gap-1", isClickable && "cursor-pointer hover:opacity-80")}
        onClick={statusData.action?.type === 'click' ? handleClick : undefined}
      >
        {statusData.view.map((element, i) => renderViewElement(element, i))}
        {statusData.badge && (
          <span
            className="text-[9px] px-1 py-0.5 rounded font-medium"
            style={{ backgroundColor: statusData.badge.color || '#666', color: '#fff' }}
          >
            {statusData.badge.value}
          </span>
        )}
      </div>
    )
  }

  return null
}
