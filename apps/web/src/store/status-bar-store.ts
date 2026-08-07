import { create } from 'zustand'

export const AppMode = {
  NORMAL: 'NORMAL',
  DRAGGING: 'DRAGGING',
} as const

export type AppMode = typeof AppMode[keyof typeof AppMode]
export type SelectMode = 'NORMAL' | 'VISUAL' | 'VISUAL_LINE'
export type TerminalMode = 'INSERT' | SelectMode

interface StatusBarState {
  appMode: AppMode
  setAppMode: (mode: AppMode) => void
  selectMode: { paneId: number; mode: SelectMode } | null
  setSelectMode: (paneId: number, mode: SelectMode | null) => void
  terminalMode: { paneId: number; mode: TerminalMode } | null
  setTerminalMode: (paneId: number, mode: TerminalMode | null) => void
}

export const useStatusBarStore = create<StatusBarState>((set) => ({
  appMode: AppMode.NORMAL,
  setAppMode: (appMode) => set({ appMode }),
  selectMode: null,
  setSelectMode: (paneId, mode) => set((state) => {
    if (mode === null) {
      return state.selectMode?.paneId === paneId ? { selectMode: null } : state
    }
    return { selectMode: { paneId, mode } }
  }),
  terminalMode: null,
  setTerminalMode: (paneId, mode) => set((state) => {
    if (mode === null) {
      return state.terminalMode?.paneId === paneId ? { terminalMode: null } : state
    }
    return { terminalMode: { paneId, mode } }
  }),
}))
