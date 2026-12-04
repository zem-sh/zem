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
  /**
   * Whether the active theme's extra `css` blob is injected. Themes can
   * `!important`-override the host app, so this is the escape hatch when one
   * breaks the UI.
   */
  themeCssEnabled: boolean
  setMode: (mode: ThemeModeSetting) => void
  setTheme: (id: string) => void
  setThemeCssEnabled: (enabled: boolean) => void
  /** Adds themes, replacing existing custom ones that share an id. Throws if an id belongs to a built-in; nothing is saved then. */
  addCustomThemes: (themes: ThemeDefinition[]) => void
  deleteCustomTheme: (id: string) => void
  setOverride: (cssVar: string, value: string) => void
  resetOverride: (cssVar: string) => void
  reset: () => void
}

const NO_THEMES: ThemeDefinition[] = []
const BUILTIN_IDS = new Set(builtinThemes.map(t => t.id))
let lastRawThemes: unknown
let lastThemes: ThemeDefinition[] = NO_THEMES
let lastDropped: string[] = []

/**
 * Config files are hand-editable, so stored themes may be malformed: keep only
 * the valid ones. Memoized on the raw reference, because the store sync runs on
 * every config change (zoom, pane registration) and a fresh array each time
 * would re-apply the whole theme and re-resolve every pane's colors.
 */
export function loadCustomThemes(raw: unknown): ThemeDefinition[] {
  if (!Array.isArray(raw)) { lastDropped = []; return NO_THEMES }
  if (raw === lastRawThemes) return lastThemes
  lastRawThemes = raw
  const dropped: string[] = []
  lastThemes = raw.flatMap(t => {
    try {
      const theme = normalizeTheme(t)
      // A custom theme may not shadow a built-in id: `addCustomThemes` rejects
      // that on import, and a hand-edited config that does it anyway would
      // leave the entry unreachable (built-ins win every lookup) and
      // undeletable, so drop it here and report it like any other bad entry.
      if (BUILTIN_IDS.has(theme.id)) {
        dropped.push(`"${theme.id}" is a built-in theme id, so the custom entry was dropped.`)
        return []
      }
      return [theme]
    } catch (e) {
      dropped.push(String((e as Error).message ?? e))
      return []
    }
  })
  lastDropped = dropped
  return lastThemes
}

/**
 * Why the last `loadCustomThemes` call discarded stored themes. The next
 * `addCustomThemes`/`deleteCustomTheme` writes the filtered list back to the
 * config, so a silent drop here is permanent — callers surface this instead.
 */
export function droppedCustomThemes(): string[] {
  return lastDropped
}

const initial = () => getConfig().general
const storedMode = initial().theme

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: storedMode === 'light' || storedMode === 'system' ? storedMode : 'dark',
  theme: initial().theme_id || 'default',
  customThemes: loadCustomThemes(initial().custom_themes),
  overrides: initial().color_overrides ?? {},
  themeCssEnabled: initial().theme_css_enabled !== false,

  setMode: (mode) => {
    updateConfig('general', 'theme', mode)
    set({ mode })
  },

  setThemeCssEnabled: (enabled) => {
    updateConfig('general', 'theme_css_enabled', enabled)
    set({ themeCssEnabled: enabled })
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
