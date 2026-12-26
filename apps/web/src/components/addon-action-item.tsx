import { useState, useEffect, useCallback, type ReactNode } from 'react'
import { renderIconOrEmoji } from '@/lib/pane-icons'
import { cn } from '@/lib/utils'
import { useToast } from './toast-provider'
import { useLayoutStore } from '@/store/layout-store'
import type { EffectiveActionPosition } from '@/lib/api'
import { addonApi } from '@/lib/api'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@zem-sh/ui'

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

export function AddonActionItem({ item, size = 'xs', tooltipSide = 'top' }: {
  item: EffectiveActionPosition
  /** `xs` fits the 20px status bar; `md` matches the 32px tab bar. */
  size?: 'xs' | 'md'
  /** The bar the item lives in: the status bar docks at the bottom edge, the tab bar at the top. */
  tooltipSide?: 'top' | 'bottom'
}) {
  const isTall = size === 'md'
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
          requires_write: Boolean(action.requires_write),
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
      // Only react if the event matches our addon+action.
      if (payload?.addon_id === item.addon_id && payload?.action_id === item.item_id) {
        loadAddonAction()
      }
    }
    window.addEventListener('addon_action_updated', handler)
    return () => window.removeEventListener('addon_action_updated', handler)
  }, [item.addon_id, item.item_id, loadAddonAction])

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
      const result = await addonApi.execute(item.addon_id, item.item_id, {})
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
      const result = await addonApi.execute(item.addon_id, item.item_id, { format: value })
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
          className="rounded px-1 py-0.5 text-[11px] bg-transparent cursor-pointer"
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
      return <span key={index} className="px-0.5 text-border text-[11px]">|</span>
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

  // Every action shows its manifest title on hover; `item_id` covers addons
  // that declare no title so the tooltip is never blank.
  const withTooltip = (node: ReactNode) => {
    const label = item.title || item.item_id
    if (!label) return node
    return (
      <Tooltip>
        <TooltipTrigger
          render={<span className="inline-flex items-center" tabIndex={-1} />}
        >
          {node}
        </TooltipTrigger>
        <TooltipContent side={tooltipSide} sideOffset={6}>
          {label}
        </TooltipContent>
      </Tooltip>
    )
  }

  if (isSelect && statusData.action?.options) {
    return withTooltip(
      <Select
        value={statusData.action.current_value || ''}
        onValueChange={(val) => {
          // Base UI clears the value (emits null) when the selected option
          // disappears — e.g. the status bar republishes `git_branch` with a
          // new session's branch list. String(null) would send the literal
          // "null" as a branch name, so drop the clear instead of forwarding it.
          if (val == null || val === '') return
          handleSelect(String(val))
        }}
      >
        <SelectTrigger
          chevron={false}
          size="sm"
          className="min-w-0 gap-1 border-none bg-transparent hover:bg-transparent text-[11px] shadow-none"
          // The trigger's base styles set their own height, padding, radius and
          // background; inline values keep bar items on the same compact rhythm
          // and unfilled against the bar. hover:bg-transparent also drops the
          // base hover:bg-input/50 class, which theme CSS treats as an input fill.
          style={{
            height: isTall ? 32 : 20,
            minHeight: 0,
            padding: isTall ? '0 8px' : '0 4px',
            borderRadius: 4,
            background: 'transparent',
            border: 'none',
            boxShadow: 'none',
          }}
        >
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
    return withTooltip(
      <div
        className={cn(
          "flex items-center gap-1 rounded text-xs",
          isTall ? "h-8 px-2" : "h-5 px-1",
          isClickable && "cursor-pointer",
        )}
        onClick={statusData.action?.type === 'click' ? handleClick : undefined}
      >
        {statusData.view.map((element, i) => renderViewElement(element, i))}
        {statusData.badge && (
          <span
            className="rounded px-1 py-px text-[9px] font-medium leading-none"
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
