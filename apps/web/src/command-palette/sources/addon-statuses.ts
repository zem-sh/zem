// ─── Addon statuses source ────────────────────────────────────────────────────
// Addon statuses render two ways: plain click statuses appear once, while
// list-select statuses (e.g. the notes addon's saved-note list) expand into one
// item per option so every list member is directly launchable.

import { useMemo } from 'react'
import { addonApi } from '@/lib/api'
import { useLayoutStore } from '@/store/layout-store'
import { useToast } from '@/components/toast-provider'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteIcon, type PaletteItem } from '../types'
import type { PaletteAddonStatus } from './addon-catalog'

export function useAddonStatusesSource(statuses: PaletteAddonStatus[]): PaletteItem[] {
  const { showToast } = useToast()

  return useMemo(() => {
    const runAddonStatus = async (status: PaletteAddonStatus, params: Record<string, unknown>) => {
      try {
        const result = await addonApi.execute(
          status.addonId,
          status.id,
          params,
        )
        if (!result.success && result.error) {
          showToast({
            title: `${status.title} failed`,
            description: result.error.message,
            status: 'error',
          })
        } else if ((result.data as { focus_pane_id?: number } | null)?.focus_pane_id) {
          const data = result.data as { focus_pane_id: number; params?: Record<string, unknown> }
          useLayoutStore.getState().focusPaneById(data.focus_pane_id)
          if (data.params) {
            window.dispatchEvent(
              new CustomEvent('pane-action', {
                detail: { paneId: data.focus_pane_id, action: 'params', params: data.params },
              }),
            )
          }
        } else if ((result.data as { open_pane?: string } | null)?.open_pane) {
          const actionResult = result.data as {
            open_pane: string
            params?: Record<string, unknown>
          }
          // Server already checked for a matching pane — create new.
          window.dispatchEvent(
            new CustomEvent('pane:new-tile', {
              detail: { kind: actionResult.open_pane, params: actionResult.params },
            }),
          )
        } else {
          showToast({
            title: status.title,
            description: `Completed · ${status.addonName}`,
            status: 'success',
            duration: 2500,
          })
        }
      } catch (error) {
        showToast({ title: `${status.title} failed`, description: String(error), status: 'error' })
      }
    }

    return statuses.flatMap((status): PaletteItem[] => {
      const icon: PaletteIcon = status.icon
        ? { kind: 'addon', value: status.icon }
        : glyph(ZapIcon)
      const isSelect = status.uiAction?.type === 'select'
      const options = isSelect ? (status.uiAction?.options ?? []) : []

      if (isSelect && options.length > 0) {
        // List-select action: one palette item per option.
        return options.map((option) => ({
          id: `addon-status-select:${status.addonId}:${status.id}:${option.value}`,
          title: option.label,
          description: `${status.title} · ${status.addonName}`,
          keywords: [
            option.label,
            status.title,
            status.description,
            status.id,
            status.addonId,
            'addon',
            'status',
            'open',
            'list',
          ],
          icon,
          badge: 'Open',
          run: () => runAddonStatus(status, { format: option.value, name: option.label }),
        }))
      }

      // A select with no options yet (e.g. before the addon has refreshed its
      // list) is not executable; plain click statuses render as-is.
      if (!status.executable || isSelect) return []
      return [
        {
          id: `addon-status:${status.addonId}:${status.id}`,
          title: status.title,
          description: `${status.description || 'Addon status'} · ${status.addonName}${
            status.location ? ` · ${status.location}` : ''
          }`,
          keywords: [
            status.title,
            status.description,
            status.id,
            status.addonId,
            'addon',
            'status',
            status.requiresWrite ? 'write' : 'read',
          ],
          icon,
          badge: status.requiresWrite ? 'Write' : 'Read',
          run: () => runAddonStatus(status, {}),
        },
      ]
    })
  }, [statuses, showToast])
}
