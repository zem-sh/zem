import { readConfig as platformReadConfig, writeConfig as platformWriteConfig } from './platform'

export interface ZemConfig {
  general: {
    theme: string
    theme_variant: string
    /**
     * User keybinding overrides: binding id -> spec string ("cmd+shift+[").
     * An empty record (the default) means no overrides. Spec strings are
     * canonicalized the same way as KeyboardEvents, so a recorded override
     * always matches the keystroke that produced it.
     */
    keymap: Record<string, string>
    /** Active keybinding profile. Older configs omit this and default to Vim. */
    keymap_profile?: 'vim' | 'emacs' | 'custom'
    /** Leader key spec string (e.g. "space", "ctrl+l"). Defaults to Space. */
    leaderKey?: string
    /** Leader-sequence hint overlay: compact, full, or disabled. */
    leaderHintMode?: 'disabled' | 'compact' | 'full'
  }
  layout: {
    padding: number
    border_size: number
    show_pane_headers: boolean
    /** Fractional width (0–1) for a newly-created pane's column. */
    default_pane_width: number
  }
  appearance: {
    noise_amount: number
    active_pane_opacity: number
    inactive_pane_opacity: number
    active_border_color: string
    inactive_border_color: string
    pane_background_color: string
    sidebar_background_color: string
    sidebar_background_transparency: number
    background_type: string
    background: string
  }
  terminal: {
    renderer: string
    font_size: number
    font_family: string
    ligatures: boolean
    font_hinting: boolean
    font_hint_target: string
    selected_local_font: string
    active_theme: string
    mouse_mode: string
    active_shaders: string[]
    line_height: number
  }
  /** Per-pane-kind settings, keyed by pane kind (e.g. "notes", "version-control").
   *  Each kind stores an opaque record persisted across sessions. */
  pane_settings: Record<string, Record<string, unknown>>
}

const defaultConfig: ZemConfig = {
  general: { theme: 'dark', theme_variant: 'default', keymap: {}, keymap_profile: 'vim', leaderKey: 'space', leaderHintMode: 'compact' },
  layout: { padding: 2, border_size: 1, show_pane_headers: true, default_pane_width: 0.5 },
  appearance: {
    noise_amount: 0,
    active_pane_opacity: 100,
    inactive_pane_opacity: 60,
    active_border_color: '',
    inactive_border_color: '',
    pane_background_color: '',
    sidebar_background_color: '',
    sidebar_background_transparency: 100,
    background_type: 'solid',
    background: '',
  },
  terminal: {
    renderer: 'auto',
    font_size: 18,
    font_family: 'fira-code',
    ligatures: true,
    font_hinting: false,
    font_hint_target: 'auto',
    selected_local_font: '',
    active_theme: 'Aizen Dark',
    mouse_mode: 'auto',
    active_shaders: [],
    line_height: 0,
  },
  pane_settings: {},
}

let currentConfig: ZemConfig = structuredClone(defaultConfig)
let saveTimeout: ReturnType<typeof setTimeout> | null = null
let initialized = false
let syncingFromConfig = false
let syncStores: ((config: ZemConfig) => void) | null = null

export function registerStoreSync(fn: (config: ZemConfig) => void) {
  syncStores = fn
}

const configFallbacks = new Map<string, (config: ZemConfig) => unknown>()

export function registerConfigFallback(key: string, resolve: (config: ZemConfig) => unknown) {
  configFallbacks.set(key, resolve)
}

function deepMerge<T extends Record<string, unknown>>(target: T, source: Partial<T>): T {
  const result = { ...target }
  for (const key of Object.keys(source) as Array<keyof T>) {
    const sv = source[key]
    const tv = target[key]
    if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) {
      ;(result as Record<string, unknown>)[key as string] = deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>)
    } else if (sv !== undefined) {
      ;(result as Record<string, unknown>)[key as string] = sv
    }
  }
  return result
}

function hasExplicitKey(obj: unknown, dotPath: string): boolean {
  const parts = dotPath.split('.')
  let current: unknown = obj
  for (const part of parts) {
    if (!current || typeof current !== 'object') return false
    if (!(part in current as Record<string, unknown>)) return false
    current = (current as Record<string, unknown>)[part]
  }
  return current !== undefined && current !== null && current !== ''
}

function parseConfig(text: string): ZemConfig {
  const parsed = JSON.parse(text)
  const config = deepMerge(defaultConfig, parsed)
  const parsedGeneral = parsed && typeof parsed === 'object'
    ? (parsed as Record<string, unknown>).general
    : undefined
  const hasProfile = parsedGeneral && typeof parsedGeneral === 'object' && 'keymap_profile' in parsedGeneral
  // Configs written before profiles existed are Vim by default, unless they
  // already contain overrides—in that case preserve the user's map as Custom.
  if (!hasProfile) {
    config.general.keymap_profile = Object.keys(config.general.keymap).length > 0 ? 'custom' : 'vim'
  }

  for (const [fallbackKey, resolve] of configFallbacks) {
    if (!hasExplicitKey(parsed, fallbackKey)) {
      const [section, key] = fallbackKey.split('.', 2) as [string, string]
      if (section && key) {
        ;(config as Record<string, Record<string, unknown>>)[section]![key] = resolve(config)
      }
    }
  }

  return config
}

export async function initConfig(): Promise<ZemConfig> {
  if (initialized) return currentConfig

  try {
    const raw = await platformReadConfig()
    if (raw) {
      currentConfig = parseConfig(raw)
    }
  } catch { }

  initialized = true

  if (syncStores) {
    syncingFromConfig = true
    syncStores(currentConfig)
    syncingFromConfig = false
  }

  return currentConfig
}

export function getConfig(): ZemConfig {
  return currentConfig
}

let syncingFromExternal = false
let reloadTimeout: ReturnType<typeof setTimeout> | null = null

export function updateConfig(section: string, key: string, value: unknown) {
  if (syncingFromExternal || syncingFromConfig) return
  const oldValue = (currentConfig as unknown as Record<string, Record<string, unknown>>)[section]![key]
  if (oldValue === value) return
  ;(currentConfig as unknown as Record<string, Record<string, unknown>>)[section]![key] = value
  scheduleSave()
}

export function reloadConfig(): void {
  if (reloadTimeout) clearTimeout(reloadTimeout)
  reloadTimeout = setTimeout(async () => {
    try {
      const raw = await platformReadConfig()
      if (raw) {
        currentConfig = parseConfig(raw)
        syncingFromExternal = true
        syncStores?.(currentConfig)
        syncingFromExternal = false
      }
    } catch { }
  }, 100)
}

function scheduleSave() {
  if (saveTimeout) clearTimeout(saveTimeout)
  saveTimeout = setTimeout(async () => {
    try {
      await platformWriteConfig(JSON.stringify(currentConfig, null, 2))
    } catch (e) {
      console.error('Failed to save config:', e)
    }
  }, 300)
}

export async function saveConfig(): Promise<void> {
  if (saveTimeout) clearTimeout(saveTimeout)
  try {
    await platformWriteConfig(JSON.stringify(currentConfig, null, 2))
  } catch (e) {
    console.error('Failed to save config:', e)
  }
}

/** Save a single setting for a pane kind. Persisted under pane_settings.<kind>.<key>. */
export function savePaneSetting(kind: string, key: string, value: unknown): void {
  const settings = { ...(currentConfig.pane_settings[kind] ?? {}) }
  ;(settings as Record<string, unknown>)[key] = value
  updateConfig('pane_settings', kind, settings)
}

/** Get all persisted settings for a pane kind. */
export function getPaneSettings(kind: string): Record<string, unknown> {
  return currentConfig.pane_settings[kind] ?? {}
}

/** Re-run the store sync callback so all currently-registered panes
 *  receive their onConfigChange with the latest config. Call this after
 *  registerPanes() completes — the initial syncStores during initConfig()
 *  fires before any panes are registered. */
export function syncRegisteredPaneConfigs(): void {
  if (syncStores) {
    syncingFromConfig = true
    syncStores(currentConfig)
    syncingFromConfig = false
  }
}

// Expose on window so panes loaded as independent packages can persist settings.
if (typeof window !== 'undefined') {
  ;(window as any).__zemPaneConfig = { savePaneSetting, getPaneSettings }
}
