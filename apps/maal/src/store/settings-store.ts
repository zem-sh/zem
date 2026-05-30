import { create } from 'zustand'

interface SettingsStore {
  open: boolean
  tab: string
  setOpen: (open: boolean) => void
  setTab: (tab: string) => void
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  open: false,
  tab: 'general',
  setOpen: (open) => set({ open }),
  setTab: (tab) => set({ tab }),
}))
