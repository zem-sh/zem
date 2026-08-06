import { create } from 'zustand'
import { updateConfig } from '@/lib/config'
import { getKeymapPreset, type KeymapProfile } from '@/lib/keymap-presets'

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
  profile: KeymapProfile
  /** Rebind one binding to a spec string ("cmd+shift+["). */
  setBinding: (id: string, spec: string) => void
  /** Drop one override, restoring that binding's default. */
  resetBinding: (id: string) => void
  /** Drop every override. */
  resetAll: () => void
  /** Replace the whole keymap (import). */
  replaceKeymap: (keymap: Record<string, string>) => void
  /** Select a built-in profile or the editable Custom profile. */
  setProfile: (profile: KeymapProfile) => void
}

// `updateConfig` short-circuits on `oldValue === value`, so every write must be a
// fresh object rather than a mutation of the current one.
function persist(keymap: Record<string, string>, profile: KeymapProfile) {
  updateConfig('general', 'keymap', keymap)
  updateConfig('general', 'keymap_profile', profile)
}

export const useKeymapStore = create<KeymapStore>((set, get) => ({
  keymap: {},
  profile: 'vim',

  setBinding: (id, spec) => {
    const next = { ...get().keymap, [id]: spec }
    persist(next, 'custom')
    set({ keymap: next, profile: 'custom' })
  },

  resetBinding: (id) => {
    const { keymap, profile } = get()
    if (!(id in keymap)) return
    const next = { ...keymap }
    if (profile === 'custom') {
      delete next[id]
    } else {
      const preset = getKeymapPreset(profile).keymap
      if (preset[id] === undefined) delete next[id]
      else next[id] = preset[id]
    }
    persist(next, profile)
    set({ keymap: next, profile })
  },

  resetAll: () => {
    const { keymap, profile } = get()
    if (Object.keys(keymap).length === 0 && profile === 'vim') return
    // "Reset all" means restore the app's native defaults. Users can select
    // Emacs again explicitly when they want that preset back.
    const next: Record<string, string> = {}
    persist(next, 'vim')
    set({ keymap: next, profile: 'vim' })
  },

  replaceKeymap: (keymap) => {
    const next = { ...keymap }
    persist(next, 'custom')
    set({ keymap: next, profile: 'custom' })
  },

  setProfile: (profile) => {
    const next = profile === 'custom' ? get().keymap : { ...getKeymapPreset(profile).keymap }
    persist(next, profile)
    set({ keymap: next, profile })
  },
}))
