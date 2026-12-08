// ─── Panes source ─────────────────────────────────────────────────────────────
// Every pane in the focused session, plus the named state a pane carries (saved
// note, explorer path, …) so it is discoverable by name.

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { paneRegistry } from '@zem-sh/pane'
import { useLayoutStore, getActiveColumns, getActivePanes } from '@/store/layout-store'
import { resolvePaneTitle } from '@/lib/pane-title'
import { FolderTreeIcon } from '@hugeicons/core-free-icons'
import { glyph, type PaletteItem } from '../types'
import { normalizeTerms } from '../filter-legacy'

/** Extract searchable text from a pane's extra data so named state (e.g. saved
 *  notes, connections, directories) is discoverable in the command palette. */
function extractPaneExtraSearchTerms(extra?: Record<string, unknown> | null): string[] {
  if (!extra || typeof extra !== 'object') return []
  const terms: string[] = []

  // Notes pane: saved note name and directory
  const notes = extra.notes as Record<string, unknown> | undefined
  if (notes && typeof notes === 'object') {
    if (typeof notes.noteName === 'string' && notes.noteName.trim()) {
      terms.push(notes.noteName.trim())
    }
    if (typeof notes.directory === 'string' && notes.directory.trim()) {
      const last = notes.directory.split('/').pop() ?? ''
      if (last) terms.push(last)
      terms.push(notes.directory)
    }
  }

  // Explorer pane: connection label and current path
  const explorer = extra.explorer as Record<string, unknown> | undefined
  if (explorer && typeof explorer === 'object') {
    if (typeof explorer.path === 'string' && explorer.path.trim()) {
      const last = explorer.path.split('/').pop() ?? ''
      if (last) terms.push(last)
    }
  }

  // Generic: any string values from extra (up to reasonable depth)
  const walk = (obj: unknown, depth: number) => {
    if (depth > 2 || !obj || typeof obj !== 'object') return
    for (const value of Object.values(obj)) {
      if (typeof value === 'string' && value.length > 1 && value.length < 120) {
        const trimmed = value.trim()
        if (trimmed && !terms.includes(trimmed)) terms.push(trimmed)
      } else if (typeof value === 'object' && value !== null) {
        walk(value, depth + 1)
      }
    }
  }
  walk(extra, 0)

  return normalizeTerms(terms)
}

export function usePanesSource(): PaletteItem[] {
  const { sessions, focusedWs, focusedPaneId } = useLayoutStore(
    useShallow((s) => ({
      sessions: s.sessions,
      focusedWs: s.focusedWs,
      focusedPaneId: s.focusedPaneId,
    })),
  )

  return useMemo(() => {
    const currentWs = sessions[focusedWs]
    if (!currentWs) return []
    const columns = getActiveColumns(currentWs)

    return getActivePanes(currentWs).map((pane): PaletteItem => {
      const paneTitle = resolvePaneTitle(pane)
      const isFocused = pane.id === focusedPaneId
      const colIdx = columns.findIndex((c) => c.id === pane.columnId) + 1
      const extraTerms = extractPaneExtraSearchTerms(pane.extra)

      return {
        id: `pane:${pane.id}`,
        title: paneTitle,
        description: `${currentWs.name} / Column ${colIdx}`,
        keywords: [
          paneTitle,
          pane.kind,
          `pane ${pane.id}`,
          currentWs.name,
          ...extraTerms,
          ...(isFocused ? ['focused', 'active'] : []),
        ],
        icon: glyph(paneRegistry.getIcon(pane.kind) ?? FolderTreeIcon),
        titleTags: isFocused
          ? [{ kind: 'pane-id', value: pane.id }, { kind: 'active' }]
          : [{ kind: 'pane-id', value: pane.id }],
        run: () => useLayoutStore.getState().focusPaneById(pane.id),
      }
    })
  }, [sessions, focusedWs, focusedPaneId])
}
