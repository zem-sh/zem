// ─── Sessions source ──────────────────────────────────────────────────────────

import { useMemo } from 'react'
import { useLayoutStore, getActiveColumns } from '@/store/layout-store'
import { FolderKanbanIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteItem } from '../types'

export function useSessionsSource(): PaletteItem[] {
  const sessions = useLayoutStore((s) => s.sessions)

  return useMemo(
    () =>
      sessions.map(
        (session, index): PaletteItem => ({
          id: `session:${session.id}`,
          title: session.name,
          description: `${getActiveColumns(session).length} column${
            getActiveColumns(session).length !== 1 ? 's' : ''
          }`,
          keywords: [session.name, `session ${index + 1}`],
          icon: glyph(FolderKanbanIcon),
          run: () => useLayoutStore.getState().selectSession(index),
        }),
      ),
    [sessions],
  )
}
