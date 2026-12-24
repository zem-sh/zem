// ─── Layout Store Helpers ─────────────────────────────────────────────────────
// Pure helper functions for reading the client-side layout state.
// The server is the authority for layout decisions via LayoutSnapshot.

import type { Pane, Tab, Session, Column } from './layout-types'

// ─── Navigation Helpers ──────────────────────────────────────────────────────

export function getColumnPanes(panes: Pane[], columnId: number): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

export function getActiveTab(session: Session): Tab | undefined {
  if (session.tabs.length === 0) return undefined
  const tabId = session.focusedTabId
  if (tabId != null) {
    return session.tabs.find(t => t.id === tabId) ?? session.tabs[0]
  }
  return session.tabs[0]
}

/** Active tab engine id. Missing values are the default tiling engine. */
export function getActiveLayoutType(session: Session): string {
  return getActiveTab(session)?.layoutType ?? 'tiling'
}

export function isTilingLayout(layoutType: string | undefined): boolean {
  return (layoutType ?? 'tiling') === 'tiling'
}

/** Get the active tab's columns. */
export function getActiveColumns(session: Session): Column[] {
  return getActiveTab(session)?.columns ?? []
}

/** Get the active tab's panes. */
export function getActivePanes(session: Session): Pane[] {
  return getActiveTab(session)?.panes ?? []
}

/** Find the tab a pane belongs to in a session (or undefined). */
export function findTabForPane(session: Session, paneId: number): Tab | undefined {
  for (const tab of session.tabs) {
    if (tab.panes.some(p => p.id === paneId)) return tab
  }
  return undefined
}

/**
 * The pane of `columnId` at the same row index as `rowIndex`, clamped to the
 * column's height. Used when focus crosses columns so it lands on "the exact
 * previous row" instead of always starting at the first pane.
 */
export function paneAtSameRow(panes: Pane[], columnId: number, rowIndex: number): Pane | undefined {
  const colPanes = getColumnPanes(panes, columnId)
  if (colPanes.length === 0) return undefined
  return colPanes[Math.min(rowIndex, colPanes.length - 1)]
}
