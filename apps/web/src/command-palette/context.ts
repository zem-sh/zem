// ─── Context boosts ───────────────────────────────────────────────────────────
// Where the user already is decides ties: the focused pane and the current
// session outrank an equally good match somewhere else. The boost is a pure
// function of two store values, so the search memo stays valid until focus
// actually moves.

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { SearchDoc } from '@zem-sh/command-search'
import { useLayoutStore } from '@/store/layout-store'

export const FOCUSED_PANE_BOOST = 0.15
export const CURRENT_SESSION_BOOST = 0.08

export interface PaletteContext {
  /** Part of every memo key, so a focus change can never reuse stale results. */
  key: string
  boost: (doc: SearchDoc) => number
}

export function usePaletteContext(): PaletteContext {
  const { focusedPaneId, focusedWs, sessions } = useLayoutStore(
    useShallow((s) => ({
      focusedPaneId: s.focusedPaneId,
      focusedWs: s.focusedWs,
      sessions: s.sessions,
    })),
  )
  const activeSessionId = sessions[focusedWs]?.id

  return useMemo(() => {
    const paneItemId = focusedPaneId === null ? null : `pane:${focusedPaneId}`
    const sessionItemId = activeSessionId === undefined ? null : `session:${activeSessionId}`
    return {
      key: `${paneItemId ?? ''}|${sessionItemId ?? ''}`,
      boost: (doc: SearchDoc) => {
        if (paneItemId !== null && doc.id === paneItemId) return FOCUSED_PANE_BOOST
        if (sessionItemId !== null && doc.id === sessionItemId) return CURRENT_SESSION_BOOST
        return 0
      },
    }
  }, [focusedPaneId, activeSessionId])
}
