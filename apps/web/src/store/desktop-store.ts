import { create } from 'zustand'
import { getDesktopState, type DesktopState } from '@/lib/desktop'

interface DesktopStore {
  state: DesktopState | null
  refresh: () => Promise<void>
  setState: (state: DesktopState) => void
}

export const useDesktopStore = create<DesktopStore>((set) => ({
  state: null,
  refresh: async () => set({ state: await getDesktopState() }),
  setState: (state) => set({ state }),
}))
