import { create } from 'zustand'

export interface ContextMenuItem {
  type: 'item'
  label: string
  /** Optional second line shown under the label (e.g. pane descriptions). */
  description?: string
  shortcut?: string
  icon?: React.ReactNode
  danger?: boolean
  disabled?: boolean
  onClick?: () => void
  children?: ContextMenuItem[]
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
