import type { KeyChord, LeaderConfig } from "./types"
import { chordKey, canonicalizeChord } from "./keystroke"

export const DEFAULT_LEADER: KeyChord = { key: "a", ctrl: true } // Ctrl+A, like tmux/emacs style

export function resolveLeaderConfig(cfg?: Partial<LeaderConfig>): LeaderConfig {
  const keys = cfg?.keys && cfg.keys.length > 0 ? cfg.keys : [DEFAULT_LEADER]
  // Canonicalize, exactly as a binding's keys and a KeyboardEvent are: a leader
  // declared as `{ key: "A", shift: true }` or `{ key: "?", shift: true }` must
  // match the chord the user actually types, or it never fires at all.
  return { keys: keys.map(canonicalizeChord) }
}

export function isLeaderChord(chord: KeyChord, cfg: LeaderConfig): boolean {
  return cfg.keys.some((l) => chordKey(l) === chordKey(chord))
}
