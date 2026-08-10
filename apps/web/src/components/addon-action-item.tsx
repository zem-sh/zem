import { useState, useEffect, useCallback } from 'react'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select'
import { cn } from '@/lib/utils'
import { useToast } from './toast-provider'
import { useConnectionStore } from '@/store/connection-store'
import { useLayoutStore } from '@/store/layout-store'
import type { EffectiveActionPosition } from '@/lib/api'
import { addonApi } from '@/lib/api'

interface StatusViewElement {
  type: string
  value: string
  color: string
  data?: {
    pane_id?: number
    title?: string
  } | null
}

interface StatusBadge {
  value: string
  color: string
}

interface StatusAction {
  type: 'click' | 'select'
  command?: string
  current_value?: string
  options?: Array<{ value: string; label: string }>
}

interface StatusData {
  view: StatusViewElement[]
  badge?: StatusBadge
  action?: StatusAction
  requires_write?: boolean
}

export function AddonActionItem({ item }: { item: EffectiveActionPosition }) {
  const { showToast } = useToast()
  const [statusData, setStatusData] = useState<StatusData | null>(null)
  const [loading, setLoading] = useState(true)

  const workspaceId = useConnectionStore(s => s.activeWorkspace?.workspaceId)

  const loadAddonAction = useCallback(async () => {
    try {
      const { addonApi } = await import('@/lib/api')
      const action = await addonApi.getAction(item.addon_id, item.item_id, workspaceId)

      if (action) {
        setStatusData({
          view: action.view || [],
          badge: action.badge || undefined,
          action: action.ui_action || undefined,
          requires_write: Boolean(action.requires_write),
        })
      }
    } catch {
    } finally {
      setLoading(false)
    }
  }, [item.addon_id, item.item_id, workspaceId])

  useEffect(() => {
    loadAddonAction()
  }, [loadAddonAction])

  useEffect(() => {
    const handler = (e: Event) => {
      const payload = (e as CustomEvent).detail
      // Only react if the event matches our addon+action, and either the event
      // is global (workspace_id=0) or matches our current workspace.
      if (payload?.addon_id === item.addon_id && payload?.action_id === item.item_id) {
        const eventWs = payload.workspace_id ?? 0
        if (eventWs === 0 || eventWs === workspaceId) {
          loadAddonAction()
        }
      }
    }
    window.addEventListener('addon_action_updated', handler)
    return () => window.removeEventListener('addon_action_updated', handler)
  }, [item.addon_id, item.item_id, workspaceId, loadAddonAction])

  const handleActionResponse = (data: unknown) => {
    const response = data as { open_pane?: string; params?: Record<string, unknown>; focus_pane_id?: number; error?: string } | null
    if (response?.focus_pane_id) {
      useLayoutStore.getState().focusPaneById(response.focus_pane_id)
      if (response.params) {
        window.dispatchEvent(new CustomEvent('pane-action', {
          detail: { paneId: response.focus_pane_id, action: 'params', params: response.params },
        }))
      }
      return true
    }
    if (response?.open_pane) {
      // Server already checked for an existing matching pane (by noteId, etc.)
      // and decided none exists — create a new one, don't recycle.
      window.dispatchEvent(new CustomEvent('pane:new-tile', {
        detail: { kind: response.open_pane, params: response.params },
      }))
      return true
    }
    return false
  }

  const handleClick = async () => {
    if (!statusData?.action || statusData.action.type !== 'click') return
    try {
      const { ERR_ADDON_PROCESS_DEAD } = await import('@/lib/api/types')
      const result = await addonApi.execute(item.addon_id, item.item_id, {}, useLayoutStore.getState().focusedPaneId ?? undefined)
      if (!result.success && result.error) {
        // React to the coded error instead of parsing message text: a dead
        // addon is a host condition, distinct from a handler-level failure.
        if (result.error.code === ERR_ADDON_PROCESS_DEAD) {
          showToast({ title: 'Addon unavailable', description: result.error.message, status: 'error', duration: 5000 })
        } else {
          showToast({ title: result.error.message, status: 'error', duration: 5000 })
        }
      } else {
        handleActionResponse(result.data)
      }
    } catch (e) {
      showToast({ title: String(e), status: 'error', duration: 5000 })
    }
  }

  const handleSelect = async (value: string) => {
    if (!statusData?.action || statusData.action.type !== 'select') return
    try {
      const result = await addonApi.execute(item.addon_id, item.item_id, { format: value }, useLayoutStore.getState().focusedPaneId ?? undefined)
      if (!result.success && result.error) {
        showToast({ title: 'Action Error', description: result.error.message, status: 'error', duration: 5000 })
      } else if (!handleActionResponse(result.data)) {
        // The select handler also passes the chosen value as the `name` so the
        // pane that gets opened knows which note was picked.
      }
    } catch (e) {
      showToast({ title: String(e), status: 'error', duration: 5000 })
    }
  }

  const renderViewElement = (element: StatusViewElement, index: number) => {
    // Elements carrying a `pane_id` act on a specific pane (e.g. the terminal
    // addon's agent list): clicking jumps straight to that pane.
    if (element.data?.pane_id != null) {
      const paneId = element.data.pane_id
      return (
        <button
          key={index}
          type="button"
          title={element.data.title || undefined}
          onClick={(e) => {
            e.stopPropagation()
            useLayoutStore.getState().focusPaneById(paneId)
          }}
          className="rounded px-1 py-px text-[11px] bg-transparent cursor-pointer hover:bg-accent/25 hover:opacity-90 transition-colors"
          style={{ color: element.color || undefined }}
        >
          {element.value}
        </button>
      )
    }

    if (element.type === 'icon') {
      return (
        <span key={index} style={{ color: element.color || undefined }} className="inline-flex">
          {renderIconOrEmoji(element.value, null)}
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
        <SelectTrigger chevron={false} size="sm" className="py-0 px-0 border-none  min-w-0 gap-1 text-[11px]" style={{ height: 'auto', minHeight: 0, background: 'transparent' }}>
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
        className={cn("flex items-center gap-1  text-xs", isClickable && "cursor-pointer hover:opacity-80")}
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
