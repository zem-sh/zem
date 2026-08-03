import { create } from 'zustand'
import { updateConfig } from '@/lib/config'
import type { KeyChord } from '@zem/keybinding'

interface LeaderStore {
  leaderKey: KeyChord[]
  setLeaderKey: (chords: KeyChord[]) => void
}

// Default leader is Space
const DEFAULT_LEADER: KeyChord[] = [{ key: ' ' }]

export const useLeaderStore = create<LeaderStore>((set) => ({
  leaderKey: DEFAULT_LEADER,

  setLeaderKey: (chords) => {
    // Persist as spec string
    const spec = chords.map(c => {
      const parts: string[] = []
      if (c.ctrl) parts.push('ctrl')
      if (c.meta) parts.push('meta')
      if (c.alt) parts.push('alt')
      if (c.shift) parts.push('shift')
      parts.push(c.key)
      return parts.join('+')
    }).join(' ')
    updateConfig('general', 'leaderKey', spec)
    set({ leaderKey: chords })
  },
}))