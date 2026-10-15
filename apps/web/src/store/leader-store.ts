import { create } from 'zustand'
import { updateConfig } from '@/lib/config'
import { chordToSpec, type KeyChord } from '@zem-sh/keybinding'

interface LeaderStore {
  leaderKey: KeyChord[]
  setLeaderKey: (chords: KeyChord[]) => void
}

// Default leader is Ctrl+A
const DEFAULT_LEADER: KeyChord[] = [{ key: 'a', ctrl: true }]

export const useLeaderStore = create<LeaderStore>((set) => ({
  leaderKey: DEFAULT_LEADER,

  setLeaderKey: (chords) => {
    // Serialize with chordToSpec so Space → "space", not the literal " " which
    // cannot survive the round-trip through parseSpec (whitespace is a separator).
    const spec = chords.map(chordToSpec).join(' ')
    updateConfig('general', 'leaderKey', spec)
    set({ leaderKey: chords })
  },
}))
