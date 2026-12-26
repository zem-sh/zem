// ─── Pane operations source ───────────────────────────────────────────────────
// Context-aware: only operations for the currently focused pane's kind are
// listed, and they only run against that pane instance. With no focused pane
// (or no session/tab) the source contributes nothing.

import { useMemo } from 'react'
import { canInvokeAddonOperation, queryApi, mutationApi } from '@/lib/api'
import { useLayoutStore, getActivePanes } from '@/store/layout-store'
import { useToast } from '@/components/toast-provider'
import type { AddonOperationDef } from '@/store/addon-cache'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteIcon, type PaletteItem } from '../types'

export function useAddonOperationsSource(
  operations: AddonOperationDef[],
  role?: string | null,
): PaletteItem[] {
  const { showToast } = useToast()
  const focusedPaneKind = useLayoutStore((state) => {
    const session = state.sessions[state.focusedWs]
    if (!session) return null
    const pane = getActivePanes(session).find((p) => p.id === state.focusedPaneId)
    return pane?.kind ?? null
  })

  return useMemo(
    () =>
      operations.flatMap((operation): PaletteItem[] => {
        if (operation.scope !== 'pane' || !operation.pane) return []
        if (!focusedPaneKind || operation.pane !== focusedPaneKind) return []
        if (!canInvokeAddonOperation(operation.kind, role)) return []
        const pane = operation.pane
        const title = (operation.title || operation.name).replace(/_/g, ' ')
        const icon: PaletteIcon = operation.icon
          ? { kind: 'addon', value: operation.icon }
          : glyph(ZapIcon)
        return [
          {
            id: `addon-operation:${operation.addonId}:${pane}:${operation.name}`,
            title,
            description: operation.description || `${operation.addonId} / ${pane}`,
            keywords: [
              operation.name,
              operation.title ?? '',
              operation.description,
              pane,
              operation.addonId,
              operation.addonName,
              'addon',
              operation.kind,
            ],
            icon,
            badge: operation.kind === 'mutation' ? 'Write' : 'Read',
            run: async () => {
              const state = useLayoutStore.getState()
              const session = state.sessions[state.focusedWs]
              const activePane = session
                ? getActivePanes(session).find((p) => p.id === state.focusedPaneId)
                : undefined
              if (activePane?.kind !== pane) {
                showToast({
                  title: `${title} needs a ${pane} pane`,
                  description: 'Focus a pane of that kind before running this operation.',
                  status: 'error',
                })
                return
              }
              try {
                const runner = operation.kind === 'query' ? queryApi : mutationApi
                const target = operation.requiresInstance
                  ? { scope: 'pane' as const, pane, pane_id: activePane.id }
                  : { scope: 'pane' as const, pane }
                const result = await runner.run(operation.name, {
                  addon: operation.addonId,
                  target,
                  params: '',
                  role,
                })
                if (!result.success && result.error) {
                  showToast({
                    title: `${title} failed`,
                    description: result.error.message,
                    status: 'error',
                  })
                }
              } catch (error) {
                showToast({
                  title: `${title} failed`,
                  description: String(error),
                  status: 'error',
                })
              }
            },
          },
        ]
      }),
    [operations, focusedPaneKind, role, showToast],
  )
}
