import { create } from 'zustand'

interface ZenModeState {
  zen: boolean
  setZen: (zen: boolean) => void
  toggleZen: () => void
}

export const useZenModeStore = create<ZenModeState>((set) => ({
  zen: false,
  setZen: (zen) => set({ zen }),
  toggleZen: () => set((s) => ({ zen: !s.zen })),
}))
