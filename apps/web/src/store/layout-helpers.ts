// ─── Layout Store Helpers ─────────────────────────────────────────────────────
// Pure helper functions for reading the client-side layout state.
// The server is the authority for layout decisions via LayoutSnapshot.

import type { Pane, Tab, Project, Column } from './layout-types'

// ─── Navigation Helpers ──────────────────────────────────────────────────────

export function getColumnPanes(panes: Pane[], columnId: number): Pane[] {
  return panes
    .filter(p => p.columnId === columnId)
    .sort((a, b) => a.rowIndex - b.rowIndex)
}

export function getActiveTab(project: Project): Tab | undefined {
  if (project.tabs.length === 0) return undefined
  const tabId = project.focusedTabId
  if (tabId != null) {
    return project.tabs.find(t => t.id === tabId) ?? project.tabs[0]
  }
  return project.tabs[0]
}

/** Get the active tab's columns. */
export function getActiveColumns(project: Project): Column[] {
  return getActiveTab(project)?.columns ?? []
}

/** Get the active tab's panes. */
export function getActivePanes(project: Project): Pane[] {
  return getActiveTab(project)?.panes ?? []
}

/** Find the tab a pane belongs to in a project (or undefined). */
export function findTabForPane(project: Project, paneId: number): Tab | undefined {
  for (const tab of project.tabs) {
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
