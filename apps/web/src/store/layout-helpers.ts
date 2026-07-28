// ─── Layout Store Helpers ─────────────────────────────────────────────────────
// Pure helper functions and utilities used by the layout store.

import type { Pane, Tab, Project, Column } from './layout-types'

// ─── Column ID Generation ────────────────────────────────────────────────────

const COL_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const COL_ID_LEN = 8

export const newColumnId = (): string => {
  const buf = new Uint8Array(COL_ID_LEN)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf)
  } else {
    for (let i = 0; i < COL_ID_LEN; i++) buf[i] = Math.floor(Math.random() * 256)
  }
  let out = ''
  for (let i = 0; i < COL_ID_LEN; i++) out += COL_ID_ALPHABET[buf[i]! % COL_ID_ALPHABET.length]
  return out
}

// ─── Navigation Helpers ──────────────────────────────────────────────────────

export function getColumnPanes(panes: Pane[], columnId: string): Pane[] {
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



// ─── Factory Helpers ─────────────────────────────────────────────────────────

export const makePane = (kind: string = 'terminal', title?: string): Pane => ({
  id: 0,
  title: title ?? '',
  kind,
  columnId: '',
  rowIndex: 0,
  height: 1,
})
