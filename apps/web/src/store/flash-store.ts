import { create } from 'zustand'
import type { FlashTarget } from '@/lib/flash/labeler'

interface FlashState {
  active: boolean
  targets: FlashTarget[]
  /** The label prefix the user has typed so far. */
  typed: string
  begin: (targets: FlashTarget[]) => void
  end: () => void
  setTyped: (typed: string) => void
  refreshTargets: (targets: FlashTarget[]) => void
}

export const useFlashStore = create<FlashState>((set) => ({
  active: false,
  targets: [],
  typed: '',
  begin: (targets) => set({ active: true, targets, typed: '' }),
  end: () => set({ active: false, targets: [], typed: '' }),
  setTyped: (typed) => set({ typed }),
  refreshTargets: (targets) => set({ targets }),
}))
