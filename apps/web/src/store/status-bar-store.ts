import { create } from 'zustand'

interface StatusBarState {
  status: string
  setStatus: (status: string) => void
}

export const useStatusBarStore = create<StatusBarState>((set) => ({
  status: 'NORMAL',
  setStatus: (status) => set({ status }),
}))
