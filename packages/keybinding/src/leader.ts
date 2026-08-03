import type { KeyChord, LeaderConfig } from "./types"
import { chordKey } from "./keystroke"

export const DEFAULT_LEADER: KeyChord = { key: " " } // Space, like tmux/zem style
export const DEFAULT_LEADER_TIMEOUT_MS = 750

export function resolveLeaderConfig(cfg?: Partial<LeaderConfig>): LeaderConfig {
  return {
    keys: cfg?.keys && cfg.keys.length > 0 ? cfg.keys : [DEFAULT_LEADER],
    timeoutMs: cfg?.timeoutMs ?? DEFAULT_LEADER_TIMEOUT_MS,
  }
}

export function isLeaderChord(chord: KeyChord, cfg: LeaderConfig): boolean {
  return cfg.keys.some((l) => chordKey(l) === chordKey(chord))
}
