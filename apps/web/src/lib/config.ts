import { readConfig as platformReadConfig, writeConfig as platformWriteConfig } from './platform'
import {
  DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO,
  DEFAULT_LAYOUT_ANIMATION_STIFFNESS,
} from './layout-motion'
import type { ThemeDefinition } from './theme'

export interface ZemConfig {
  general: {
    /** Appearance mode: `'dark' | 'light' | 'system'`. */
    theme: string
    /** Active theme id; see lib/theme.ts for the theme format. */
    theme_id: string
    /** Themes the user imported from JSON files. */
    custom_themes?: ThemeDefinition[]
    /** Per-CSS-variable color overrides layered on top of the active theme. */
    color_overrides?: Record<string, string>
    /**
     * Whether the active theme's extra `css` blob is injected. Defaults to
     * true; turn it off when a theme's CSS breaks the host UI.
     */
    theme_css_enabled?: boolean
    /**
     * User keybinding overrides: binding id -> spec string ("cmd+shift+[").
     * An empty record (the default) means no overrides. Spec strings are
     * canonicalized the same way as KeyboardEvents, so a recorded override
     * always matches the keystroke that produced it.
     */
    keymap: Record<string, string>
    /** Active keybinding profile. Older configs omit this and default to Vim. */
    keymap_profile?: 'vim' | 'emacs' | 'custom'
    /** Leader key spec string (e.g. "ctrl+a", "space"). Defaults to Ctrl+A. */
    leaderKey?: string
    /** Leader-sequence hint overlay: compact, full, or disabled. */
    leaderHintMode?: 'disabled' | 'compact' | 'full'
    /** Milliseconds a pending key sequence waits for the next key. `0` = no limit. */
    sequenceTimeoutMs?: number
    /** Scale applied to the whole app UI (1 = 100%). */
    zoom: number
    /** Set once the first-run onboarding has been finished or skipped. */
    onboardingComplete: boolean
    /** Show notification toasts while Zem is open. Defaults to true. */
    inAppNotifications?: boolean
    /** Show browser or OS notifications while Zem is in the background. Defaults to true. */
    systemNotifications?: boolean
    /** Play a sound for new, non-silent notifications. Defaults to true. */
    notificationSound?: boolean
    /** Which notification sound preset to play. Defaults to "ding". */
    notificationSoundId?: string
  }
  layout: {
    padding: number
    /** Gap between tiled panes, in CSS pixels. */
    gaps: number
    /** Space above the tiled panes. Falls back to `gaps` when omitted. */
    outer_top_gap?: number
    /** Space to the right of the tiled panes. Falls back to `gaps` when omitted. */
    outer_right_gap?: number
    /** Space below the tiled panes. Falls back to `gaps` when omitted. */
    outer_bottom_gap?: number
    /** Space to the left of the tiled panes. Falls back to `gaps` when omitted. */
    outer_left_gap?: number
    /** Width of the ring around the focused pane. `0` hides the ring. Pane borders stay 1px. */
    border_size: number
    show_pane_headers: boolean
    /** Fractional width (0–1) for a newly-created pane's column. */
    default_pane_width: number
    /** Narrowest a column may be resized to (drag handle and keyboard). */
    min_pane_width: number
    /** Column widths the "cycle width presets" binding rotates through. */
    width_presets: number[]
    /** Pane heights the "cycle height presets" binding rotates through. */
    height_presets: number[]
    /** Stretch a tab's only pane over the full tab width. */
    single_pane_full_width: boolean
    /** Where the focused column lands when focus moves. */
    center_focused_column: 'never' | 'always' | 'on-overflow'
    /** Center a tab's only column. */
    always_center_single_column: boolean
    /** How new columns show their panes. */
    default_column_display: 'normal' | 'tabbed'
    /** Animate tiling layout changes with Defi-style spring motion. */
    layout_animations: boolean
    /** Layout spring stiffness (100–2000); higher moves faster. */
    layout_animation_stiffness: number
    /** Scroll/navigation damping ratio (0.5–1); 1 never overshoots. */
    layout_animation_damping_ratio: number
    /** Fractional width (0.1–1) for a newly-created floating window. */
    floating_default_width: number
    /** Fractional height (0.1–1) for a newly-created floating window. */
    floating_default_height: number
    /** Tab bar presentation. */
    tab_bar_mode: 'normal' | 'floating'
    /** Status bar presentation. */
    status_bar_mode: 'normal' | 'floating'
  }
  /** App chrome state: how the sidebar was last shown. */
  sidebar: {
    width: string
    side: 'left' | 'right'
    mode: 'normal' | 'floating'
  }
  appearance: {
    active_pane_opacity: number
    inactive_pane_opacity: number
    active_border_color: string
    sidebar_background_color: string
    background_type: string
    background: string
    /** Let the desktop show through the main background (desktop app only). */
    transparent_background?: boolean
    /** Opacity (0.05–1) of the main background when `transparent_background` is on. */
    transparent_background_alpha?: number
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
  browser: {
    /** Address-bar search engine: `'google' | 'duckduckgo' | 'bing' | 'kagi'`. */
    search_engine: string
    /** Where a page is shown: `'native'` (a real browser window) or `'proxy'`. */
    engine: string
    /** Whether the toolbar and the area behind the page wear the page's own colour. */
    page_color_header: boolean
  }
  /** Per-pane-kind settings, keyed by pane kind (e.g. "notes", "version-control").
   *  Each kind stores an opaque record persisted across sessions. */
  pane_settings: Record<string, Record<string, unknown>>
}

const defaultConfig: ZemConfig = {
  general: { theme: 'dark', theme_id: 'default', keymap: {}, keymap_profile: 'vim', leaderKey: 'ctrl+a', leaderHintMode: 'compact', sequenceTimeoutMs: 750, zoom: 1, onboardingComplete: false, inAppNotifications: true, systemNotifications: true, notificationSound: true, notificationSoundId: 'ding' },
  layout: {
    padding: 2,
    gaps: 10,
    outer_top_gap: 10,
    outer_right_gap: 10,
    outer_bottom_gap: 10,
    outer_left_gap: 10,
    border_size: 1,
    show_pane_headers: true,
    default_pane_width: 0.5,
    min_pane_width: 0.2,
    width_presets: [0.33, 0.5, 0.66, 0.8],
    height_presets: [0.33, 0.5, 0.66],
    single_pane_full_width: false,
    center_focused_column: 'never',
    always_center_single_column: false,
    default_column_display: 'normal',
    layout_animations: true,
    layout_animation_stiffness: DEFAULT_LAYOUT_ANIMATION_STIFFNESS,
    layout_animation_damping_ratio: DEFAULT_LAYOUT_ANIMATION_DAMPING_RATIO,
    floating_default_width: 0.46,
    floating_default_height: 0.52,
    tab_bar_mode: 'normal',
    status_bar_mode: 'normal',
  },
  sidebar: { width: '16rem', side: 'left', mode: 'normal' },
  appearance: {
    active_pane_opacity: 100,
    inactive_pane_opacity: 60,
    active_border_color: '',
    sidebar_background_color: '',
    background_type: 'solid',
    background: '',
    transparent_background: false,
    transparent_background_alpha: 0.5,
  },
  terminal: {
    renderer: 'auto',
    font_size: 18,
    font_family: 'jetbrains',
    ligatures: true,
    font_hinting: false,
    font_hint_target: 'auto',
    selected_local_font: '',
    active_theme: 'Aizen Dark',
    mouse_mode: 'auto',
    active_shaders: [],
    line_height: 30,
  },
  browser: {
    search_engine: 'google',
    engine: 'native',
    page_color_header: true,
  },
  pane_settings: {},
}

let currentConfig: ZemConfig = structuredClone(defaultConfig)
let saveTimeout: ReturnType<typeof setTimeout> | null = null
let initialized = false
let configLoadFailed = false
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
  } catch (error) {
    // Reading the host config can fail (e.g. the desktop bridge is
    // unavailable). Keep the defaults for this session, but remember the
    // failure: it must not be mistaken for a fresh install, and writing the
    // defaults back would destroy the user's stored settings.
    configLoadFailed = true
    console.error('Failed to load config:', error)
  }

  initialized = true

  if (syncStores) {
    syncingFromConfig = true
    try {
      syncStores(currentConfig)
    } finally {
      syncingFromConfig = false
    }
  }

  return currentConfig
}

/**
 * Whether the first-run onboarding should be shown. A config that could not be
 * read is unknown, not empty — showing onboarding for it would look like the
 * app forgot the user on every launch.
 */
export function needsOnboarding(): boolean {
  return !configLoadFailed && !currentConfig.general.onboardingComplete
}

export function getConfig(): ZemConfig {
  return currentConfig
}

export function updateConfig(section: string, key: string, value: unknown) {
  if (syncingFromConfig) return
  const oldValue = (currentConfig as unknown as Record<string, Record<string, unknown>>)[section]![key]
  if (oldValue === value) return
  ;(currentConfig as unknown as Record<string, Record<string, unknown>>)[section]![key] = value
  scheduleSave()
}

/**
 * Persist one key in a pane kind's opaque `pane_settings` record.
 *
 * Replaces the record object rather than mutating it, so a config that omitted
 * `pane_settings` never shares (and mutates) the default config's object.
 */
export function writePaneSetting(kind: string, key: string, value: unknown): void {
  if (syncingFromConfig) return
  const current = currentConfig.pane_settings?.[kind] ?? {}
  if (current[key] === value) return
  currentConfig = {
    ...currentConfig,
    pane_settings: {
      ...currentConfig.pane_settings,
      [kind]: { ...current, [key]: value },
    },
  }
  scheduleSave()
}

function scheduleSave() {
  if (saveTimeout) clearTimeout(saveTimeout)
  if (configLoadFailed) return
  saveTimeout = setTimeout(async () => {
    try {
      await platformWriteConfig(JSON.stringify(currentConfig, null, 2))
    } catch (e) {
      console.error('Failed to save config:', e)
    }
  }, 300)
}

/**
 * Write the current config out now. Returns false when nothing was written, so
 * callers that depend on persistence (onboarding) can tell the user instead of
 * pretending the change stuck.
 */
export async function saveConfig(): Promise<boolean> {
  if (saveTimeout) clearTimeout(saveTimeout)
  if (configLoadFailed) {
    console.error('Refusing to save config: the stored config could not be read.')
    return false
  }
  try {
    await platformWriteConfig(JSON.stringify(currentConfig, null, 2))
    return true
  } catch (e) {
    console.error('Failed to save config:', e)
    return false
  }
}

/** Re-run the store sync callback so all currently-registered panes
 *  receive their onConfigChange with the latest config. Call this after
 *  registerPanes() completes — the initial syncStores during initConfig()
 *  fires before any panes are registered. */
export function syncRegisteredPaneConfigs(): void {
  if (syncStores) {
    syncingFromConfig = true
    try {
      syncStores(currentConfig)
    } finally {
      syncingFromConfig = false
    }
  }
}
