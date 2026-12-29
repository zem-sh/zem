// ─── Pane operations source ───────────────────────────────────────────────────
// Context-aware: only operations for the currently focused pane's kind are
// listed, and they only run against that pane instance. With no focused pane
// (or no session/tab) the source contributes nothing.

import { useMemo } from 'react'
import { canInvokeAddonOperation } from '@/lib/api'
import { useLayoutStore, getActivePanes } from '@/store/layout-store'
import { useToast } from '@/components/toast-provider'
import { useAddonOperationDialogStore } from '@/store/addon-operation-dialog-store'
import type { AddonOperationDef } from '@/store/addon-cache'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteIcon, type PaletteItem } from '../types'

export function useAddonOperationsSource(
  operations: AddonOperationDef[],
  role?: string | null,
): PaletteItem[] {
  const { showToast } = useToast()
  const openOperation = useAddonOperationDialogStore(s => s.openOperation)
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
            // The operation renders inside the palette popup as its second
            // view, so the palette stays open instead of closing behind a dialog.
            keepOpen: true,
            run: () => {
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
              // Mutations may have side effects and any operation with required
              // inputs needs the user's values first: open the editor instead of
              // auto-running with an empty payload.
              const needsInput =
                operation.kind === 'mutation' ||
                operation.params.some((param) => param.required)
              openOperation(operation, {
                mode: needsInput ? 'params' : 'run',
                sessionId: session?.id ?? null,
                paneId: activePane.id,
                role,
              })
            },
          },
        ]
      }),
    [operations, focusedPaneKind, role, showToast, openOperation],
  )
}
