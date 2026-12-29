// ─── Add-on commands source ────────────────────────────────────────────────
// Pane-free operations: server-scoped commands need no session, session-scoped
// commands use the focused session id explicitly in their request target.

import { useMemo } from 'react'
import { canInvokeAddonOperation } from '@/lib/api'
import { useLayoutStore } from '@/store/layout-store'
import { useToast } from '@/components/toast-provider'
import { useAddonOperationDialogStore } from '@/store/addon-operation-dialog-store'
import type { AddonOperationDef } from '@/store/addon-cache'
import { ZapIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteIcon, type PaletteItem } from '../types'

export function useAddonCommandsSource(
  operations: AddonOperationDef[],
  role?: string | null,
): PaletteItem[] {
  const { showToast } = useToast()
  const openOperation = useAddonOperationDialogStore(s => s.openOperation)
  const openPicker = useAddonOperationDialogStore(s => s.openOperationPicker)
  const focusedSessionId = useLayoutStore(s => s.sessions[s.focusedWs]?.id ?? null)
  const visibleOperations = useMemo(
    () =>
      operations.filter(
        operation =>
          (operation.scope === 'server' || operation.scope === 'session') &&
          canInvokeAddonOperation(operation.kind, role),
      ),
    [operations, role],
  )

  return useMemo(() => {
    const items = visibleOperations.map((operation): PaletteItem => {
      const scope = operation.scope === 'server' ? 'server' : 'session'
      const scopeLabel = scope === 'server' ? 'Server' : 'Session'
      const title = (operation.title || operation.name).replace(/_/g, ' ')
      const addonLabel = operation.addonName || operation.addonId
      const needsSession = scope === 'session' && focusedSessionId == null
      const icon: PaletteIcon = operation.icon
        ? { kind: 'addon', value: operation.icon }
        : glyph(ZapIcon)

      return {
        id: `addon-command:${operation.addonId}:${scope}:${operation.name}`,
        title,
        description: `${operation.description || 'Add-on command'} · ${addonLabel} · ${scopeLabel}${
          needsSession ? ' · needs a session' : ''
        }`,
        keywords: [
          operation.name,
          operation.title ?? '',
          operation.description,
          operation.addonId,
          addonLabel,
          'addon',
          'command',
          scope,
          operation.kind,
        ],
        icon,
        badge: operation.kind === 'mutation' ? 'Write' : 'Read',
        // The operation renders inside the palette popup as its second view,
        // so the palette stays open instead of closing behind a dialog.
        keepOpen: true,
        run: () => {
          const state = useLayoutStore.getState()
          const currentSession = state.sessions[state.focusedWs]
          if (scope === 'session' && !currentSession) {
            showToast({
              title: `${title} needs a session`,
              description: 'Open or select a session before running this command.',
              status: 'error',
              duration: 4000,
            })
            return
          }
          // Mutations may have side effects and any operation with required
          // inputs needs the user's values first: open the editor instead of
          // auto-running with an empty payload.
          const needsInput =
            operation.kind === 'mutation' ||
            operation.params.some(param => param.required)
          openOperation(operation, {
            mode: needsInput ? 'params' : 'run',
            sessionId: scope === 'session' ? currentSession?.id ?? null : null,
            role,
          })
        },
      }
    })
    if (visibleOperations.length > 0) {
      items.push({
        id: 'addon-command-with-params',
        title: 'Run add-on command with parameters…',
        description: 'Choose an add-on command and edit its JSON parameters',
        keywords: ['addon', 'command', 'params', 'json', 'run', 'operation'],
        icon: glyph(ZapIcon),
        badge: 'Params',
        keepOpen: true,
        run: () => {
          const state = useLayoutStore.getState()
          const currentSession = state.sessions[state.focusedWs]
          openPicker(visibleOperations, {
            sessionId: currentSession?.id ?? null,
            role,
          })
        },
      })
    }
    return items
  }, [visibleOperations, role, focusedSessionId, showToast, openOperation, openPicker])
}
