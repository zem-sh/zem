// ─── Pane operations source ───────────────────────────────────────────────────
// Context-aware: an operation only runs when the focused pane is of its kind.

import { useMemo } from 'react'
import { queryApi, mutationApi } from '@/lib/api'
import { useLayoutStore, getActivePanes } from '@/store/layout-store'
import { useToast } from '@/components/toast-provider'
import type { AddonOperationDef } from '@/store/addon-cache'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteItem } from '../types'

export function useAddonOperationsSource(operations: AddonOperationDef[]): PaletteItem[] {
  const { showToast } = useToast()

  return useMemo(
    () =>
      operations.map(
        (operation): PaletteItem => ({
          id: `addon-operation:${operation.addonId}:${operation.pane}:${operation.name}`,
          title: (operation.title || operation.name).replace(/_/g, ' '),
          description: operation.description || `${operation.addonId} / ${operation.pane}`,
          keywords: [
            operation.name,
            operation.title ?? '',
            operation.description,
            operation.pane,
            operation.addonId,
            'addon',
            operation.kind,
          ],
          icon: glyph(ZapIcon),
          badge: operation.kind === 'mutation' ? 'Write' : 'Read',
          run: async () => {
            const state = useLayoutStore.getState()
            const session = state.sessions[state.focusedWs]
            const activePane = session
              ? getActivePanes(session).find((p) => p.id === state.focusedPaneId)
              : undefined
            if (activePane?.kind !== operation.pane) return
            try {
              const runner = operation.kind === 'query' ? queryApi : mutationApi
              const target = operation.requiresInstance
                ? { scope: 'pane' as const, pane: operation.pane, pane_id: activePane.id }
                : { scope: 'pane' as const, pane: operation.pane }
              const result = await runner.run(operation.name, {
                addon: operation.addonId,
                target,
                params: '',
              })
              if (!result.success && result.error) {
                showToast({
                  title: `${operation.title || operation.name} failed`,
                  description: result.error.message,
                  status: 'error',
                })
              }
            } catch (error) {
              showToast({
                title: `${operation.title || operation.name} failed`,
                description: String(error),
                status: 'error',
              })
            }
          },
        }),
      ),
    [operations, showToast],
  )
}
