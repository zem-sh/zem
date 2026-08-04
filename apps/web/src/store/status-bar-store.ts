import { create } from 'zustand'

export type SelectMode = 'NORMAL' | 'VISUAL' | 'VISUAL_LINE'

interface StatusBarState {
  status: string
  setStatus: (status: string) => void
  selectMode: SelectMode
  setSelectMode: (v: SelectMode) => void
}

export const useStatusBarStore = create<StatusBarState>((set) => ({
  status: 'NORMAL',
  setStatus: (status) => set({ status }),
  selectMode: 'NORMAL',
  setSelectMode: (selectMode) => set({ selectMode }),
}))
