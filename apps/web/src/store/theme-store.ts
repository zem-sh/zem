import { create } from 'zustand'
import { updateConfig, getConfig } from '@/lib/config'
import {
  builtinThemes,
  findThemes,
  normalizeTheme,
  themeChoices,
  type ThemeDefinition,
} from '@/lib/theme'

export type ThemeModeSetting = 'dark' | 'light' | 'system'

interface ThemeState {
  mode: ThemeModeSetting
  /** Active theme id. */
  theme: string
  /** Themes imported from JSON files. */
  customThemes: ThemeDefinition[]
  /** Per-CSS-variable color overrides layered on top of the theme. */
  overrides: Record<string, string>
  setMode: (mode: ThemeModeSetting) => void
  setTheme: (id: string) => void
  /** Adds themes, replacing existing custom ones that share an id. Throws if an id belongs to a built-in; nothing is saved then. */
  addCustomThemes: (themes: ThemeDefinition[]) => void
  deleteCustomTheme: (id: string) => void
  setOverride: (cssVar: string, value: string) => void
  resetOverride: (cssVar: string) => void
  reset: () => void
}

/** Config files are hand-editable, so stored themes may be malformed: keep only the valid ones. */
export function loadCustomThemes(raw: unknown): ThemeDefinition[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(t => {
    try { return [normalizeTheme(t)] } catch { return [] }
  })
}

const initial = () => getConfig().general
const storedMode = initial().theme

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: storedMode === 'light' || storedMode === 'system' ? storedMode : 'dark',
  theme: initial().theme_id || 'default',
  customThemes: loadCustomThemes(initial().custom_themes),
  overrides: initial().color_overrides ?? {},

  setMode: (mode) => {
    updateConfig('general', 'theme', mode)
    set({ mode })
  },

  setTheme: (id) => {
    if (!themeChoices(get().customThemes).some(t => t.id === id)) return
    // A theme pinned to one mode brings that mode with it, so its colors are
    // never shown under the opposite `dark:`/`light:` variants.
    const entries = findThemes(id, get().customThemes)
    const pinned = entries.length === 1 ? entries[0].appearance : undefined
    updateConfig('general', 'theme_id', id)
    if (pinned) updateConfig('general', 'theme', pinned)
    set({ theme: id, ...(pinned ? { mode: pinned } : {}) })
  },

  addCustomThemes: (themes) => {
    for (const theme of themes) {
      if (builtinThemes.some(t => t.id === theme.id)) {
        throw new Error(`"${theme.id}" is a built-in theme id. Rename the id in the file to import it as a custom theme.`)
      }
    }
    const ids = new Set(themes.map(t => t.id))
    const customThemes = [...get().customThemes.filter(t => !ids.has(t.id)), ...themes]
    updateConfig('general', 'custom_themes', customThemes)
    set({ customThemes })
  },

  deleteCustomTheme: (id) => {
    const customThemes = get().customThemes.filter(t => t.id !== id)
    updateConfig('general', 'custom_themes', customThemes)
    set({ customThemes })
    if (get().theme === id) get().setTheme('default')
  },

  setOverride: (cssVar, value) => {
    const overrides = { ...get().overrides, [cssVar]: value }
    updateConfig('general', 'color_overrides', overrides)
    set({ overrides })
  },

  resetOverride: (cssVar) => {
    const overrides = { ...get().overrides }
    delete overrides[cssVar]
    updateConfig('general', 'color_overrides', overrides)
    set({ overrides })
  },

  reset: () => {
    updateConfig('general', 'color_overrides', {})
    set({ overrides: {} })
    get().setMode('dark')
    get().setTheme('default')
  },
}))
