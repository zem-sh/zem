import { create } from 'zustand'

export type CommandPaletteMove = 'next' | 'previous'

interface CommandPaletteState {
  open: boolean
  navigationRequest: { id: number; direction: CommandPaletteMove } | null
  setOpen: (open: boolean) => void
  toggleOpen: () => void
  requestMove: (direction: CommandPaletteMove) => void
  clearNavigationRequest: () => void
}

export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  open: false,
  navigationRequest: null,
  setOpen: (open) => set({ open, ...(open ? {} : { navigationRequest: null }) }),
  toggleOpen: () => set((s) => ({ open: !s.open })),
  requestMove: (direction) => set({ navigationRequest: { id: Date.now() + Math.random(), direction } }),
  clearNavigationRequest: () => set({ navigationRequest: null }),
}))
