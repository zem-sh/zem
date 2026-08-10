// ─── Layout Store Helpers ─────────────────────────────────────────────────────
// Pure helper functions and utilities used by the layout store.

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

/** Get the active tab's columns. For backward compatibility in components. */
export function getActiveColumns(project: Project): Column[] {
  return getActiveTab(project)?.columns ?? []
}

/** Get the active tab's panes. For backward compatibility in components. */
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

/** True when key `a` sorts before key `b` (lexicographic). */
function isCloser(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i]! < b[i]!
  }
  return false
}

/**
 * The focus successor when a pane is closed. Mirrors the server's
 * `nearest_pane` rule: stay in the closed pane's column while it still has
 * panes (the pane filling the vacated slot — closest row, preferring the pane
 * below), and only jump to another column once the column is empty — nearest
 * by (column, row) Manhattan distance, ties to the pane below, then the
 * right. `tab` must be the tab *after* the pane was removed, with `columns`
 * in position order (as the server snapshot provides).
 */
export function nearestPane(tab: Tab, srcColIdx: number, srcRow: number): number | null {
  const paneColIdx = (p: Pane): number => {
    const idx = tab.columns.findIndex(c => c.id === p.columnId)
    return idx < 0 ? Number.MAX_SAFE_INTEGER : idx
  }

  // 1. The column still has panes: closest row, preferring the pane below.
  let sameColBest: { id: number; key: [number, number] } | null = null
  for (const p of tab.panes) {
    if (paneColIdx(p) !== srcColIdx) continue
    const rowDist = Math.abs(p.rowIndex - srcRow)
    const key: [number, number] = [rowDist, -p.rowIndex]
    if (sameColBest === null || isCloser(key, sameColBest.key)) {
      sameColBest = { id: p.id, key }
    }
  }
  if (sameColBest) return sameColBest.id

  // 2. The column is empty: nearest pane across columns.
  let bestId: number | null = null
  let bestKey: number[] | null = null
  for (const p of tab.panes) {
    const pc = paneColIdx(p)
    const colDist = Math.abs(pc - srcColIdx)
    const rowDist = Math.abs(p.rowIndex - srcRow)
    // Negated row/column so a pane below (larger row) or to the right (larger
    // column index) wins on ties — matching the server's ordering.
    const key = [colDist + rowDist, colDist, rowDist, -p.rowIndex, -pc, p.id]
    if (bestKey === null || isCloser(key, bestKey)) {
      bestKey = key
      bestId = p.id
    }
  }
  return bestId
}
