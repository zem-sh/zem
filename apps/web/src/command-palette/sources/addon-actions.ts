// ─── Addon actions source ─────────────────────────────────────────────────────
// Addon actions render two ways: plain click actions appear once, while
// list-select actions (e.g. the notes addon's saved-note list) expand into one
// item per option so every list member is directly launchable.

import { useMemo } from 'react'
import { addonApi } from '@/lib/api'
import { useLayoutStore } from '@/store/layout-store'
import { useToast } from '@/components/toast-provider'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteIcon, type PaletteItem } from '../types'
import type { PaletteAddonAction } from './addon-catalog'

export function useAddonActionsSource(actions: PaletteAddonAction[]): PaletteItem[] {
  const { showToast } = useToast()

  return useMemo(() => {
    const runAddonAction = async (action: PaletteAddonAction, params: Record<string, unknown>) => {
      try {
        const state = useLayoutStore.getState()
        const result = await addonApi.execute(
          action.addonId,
          action.id,
          params,
          state.focusedPaneId ?? undefined,
        )
        if (!result.success && result.error) {
          showToast({
            title: `${action.title} failed`,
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
            title: action.title,
            description: `Completed · ${action.addonName}`,
            status: 'success',
            duration: 2500,
          })
        }
      } catch (error) {
        showToast({ title: `${action.title} failed`, description: String(error), status: 'error' })
      }
    }

    return actions.flatMap((action): PaletteItem[] => {
      const icon: PaletteIcon = action.icon
        ? { kind: 'addon', value: action.icon }
        : glyph(ZapIcon)
      const isSelect = action.uiAction?.type === 'select'
      const options = isSelect ? (action.uiAction?.options ?? []) : []

      if (isSelect && options.length > 0) {
        // List-select action: one palette item per option.
        return options.map((option) => ({
          id: `addon-action-select:${action.addonId}:${action.id}:${option.value}`,
          title: option.label,
          description: `${action.title} · ${action.addonName}`,
          keywords: [
            option.label,
            action.title,
            action.description,
            action.id,
            action.addonId,
            'addon',
            'action',
            'open',
            'list',
          ],
          icon,
          badge: 'Open',
          run: () => runAddonAction(action, { format: option.value, name: option.label }),
        }))
      }

      // A select with no options yet (e.g. before the addon has refreshed its
      // list) is not actionable; plain click actions render as-is.
      if (!action.executable || isSelect) return []
      return [
        {
          id: `addon-action:${action.addonId}:${action.id}`,
          title: action.title,
          description: `${action.description || 'Addon action'} · ${action.addonName}${
            action.location ? ` · ${action.location}` : ''
          }`,
          keywords: [
            action.title,
            action.description,
            action.id,
            action.addonId,
            'addon',
            'action',
            action.requiresWrite ? 'write' : 'read',
          ],
          icon,
          badge: action.requiresWrite ? 'Write' : 'Read',
          run: () => runAddonAction(action, {}),
        },
      ]
    })
  }, [actions, showToast])
}
