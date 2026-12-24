import { create } from 'zustand'

export interface ContextMenuItem {
  type: 'item'
  label: string
  /** Optional second line shown under the label (e.g. pane descriptions). */
  description?: string
  /** Literal shortcut hint, for actions with no keybinding in the registry. */
  shortcut?: string
  /**
   * Id of the keybinding that runs this action. The menu resolves it live from
   * the registry, so the hint follows the configured leader, user overrides and
   * platform. Takes precedence over `shortcut`.
   */
  binding?: string
  icon?: React.ReactNode
  danger?: boolean
  disabled?: boolean
  onClick?: () => void
  children?: ContextMenuItem[]
  /**
   * Nested panel opened by hovering the row's chevron. The row keeps its own
   * `onClick`, unlike `children` which makes the whole row open the panel.
   */
  chevronChildren?: ContextMenuItem[]
}

export interface ContextMenuSeparator {
  type: 'separator'
}

export type ContextMenuEntry = ContextMenuItem | ContextMenuSeparator

interface ContextMenuState {
  open: boolean
  x: number
  y: number
  items: ContextMenuEntry[]
  show: (x: number, y: number, items: ContextMenuEntry[]) => void
  patchItems: (fn: (items: ContextMenuEntry[]) => ContextMenuEntry[]) => void
  close: () => void
}

export const useContextMenuStore = create<ContextMenuState>((set) => ({
  open: false,
  x: 0,
  y: 0,
  items: [],

  show: (x, y, items) => set({ open: true, x, y, items }),
  patchItems: (fn) => set(s => ({ items: fn(s.items) })),
  close: () => set({ open: false, items: [] }),
}))
