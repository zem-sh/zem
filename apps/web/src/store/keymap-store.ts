import { create } from 'zustand'
import { updateConfig } from '@/lib/config'

/**
 * User keybinding overrides, as spec strings keyed by binding id. Only rebound
 * ids appear here — an absent id means "use the declared default".
 *
 * This store owns persistence only. Applying the overrides to the keybinding
 * registry lives in `lib/keybinding-init.ts`, which subscribes here; keeping the
 * dependency one-directional avoids an import cycle, since keybinding-init
 * already imports the stores its actions drive.
 */
interface KeymapStore {
  keymap: Record<string, string>
  /** Rebind one binding to a spec string ("cmd+shift+["). */
  setBinding: (id: string, spec: string) => void
  /** Drop one override, restoring that binding's default. */
  resetBinding: (id: string) => void
  /** Drop every override. */
  resetAll: () => void
  /** Replace the whole keymap (import). */
  replaceKeymap: (keymap: Record<string, string>) => void
}

// `updateConfig` short-circuits on `oldValue === value`, so every write must be a
// fresh object rather than a mutation of the current one.
function persist(keymap: Record<string, string>) {
  updateConfig('general', 'keymap', keymap)
}

export const useKeymapStore = create<KeymapStore>((set, get) => ({
  keymap: {},

  setBinding: (id, spec) => {
    const next = { ...get().keymap, [id]: spec }
    persist(next)
    set({ keymap: next })
  },

  resetBinding: (id) => {
    if (!(id in get().keymap)) return
    const next = { ...get().keymap }
    delete next[id]
    persist(next)
    set({ keymap: next })
  },

  resetAll: () => {
    if (Object.keys(get().keymap).length === 0) return
    const next: Record<string, string> = {}
    persist(next)
    set({ keymap: next })
  },

  replaceKeymap: (keymap) => {
    const next = { ...keymap }
    persist(next)
    set({ keymap: next })
  },
}))
