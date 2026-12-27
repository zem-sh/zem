import { paneRegistry } from '@zem-sh/pane'
import { useSettingsStore, DEFAULT_SEQUENCE_TIMEOUT_MS } from '@/store/settings-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useLeaderStore } from '@/store/leader-store'
import { loadCustomThemes, useThemeStore } from '@/store/theme-store'
import { getConfig, registerStoreSync, registerConfigFallback, type ZemConfig } from './config'
import { applyZoom, clampZoom, updatePaneConfig } from './zoom'
import { defaultTheme, resolveThemeVars, themeForMode } from './theme'
import { setPaneConfigHelpers } from './pane-runtime'
import { parseSpec } from '@zem-sh/keybinding'
import { getKeymapPreset, keymapsEqual } from './keymap-presets'

/** Stable empty fallback, so a config without overrides keeps one identity across syncs. */
const NO_OVERRIDES: Record<string, string> = {}

/**
 * Resolve the effective theme mode from a ZemConfig.
 */
function resolveThemeMode(config: ZemConfig): 'dark' | 'light' {
  if (config.general.theme === 'light') return 'light'
  if (config.general.theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

/**
 * Wire up config helpers and register theme-derived fallbacks + store sync.
 * Call once at app boot, after `initConfig()`.
 */
export function setupConfigSync(): void {
  // Forwarded to pane modules (notably the terminal pane) when they load.
  setPaneConfigHelpers(updatePaneConfig, getConfig as () => { terminal: Record<string, unknown>; browser: Record<string, unknown> })

  // ── Theme-derived config fallbacks ──────────────────────────────────────────
  registerConfigFallback('appearance.pane_background_color', (config: ZemConfig) =>
    resolveThemeVars(themeForMode(config.general.theme_id, resolveThemeMode(config), config.general.custom_themes))['--pane'] ?? '',
  )

  // ── Store sync ──────────────────────────────────────────────────────────────
  registerStoreSync((config: ZemConfig) => {
    const a = config.appearance
    const updates: Record<string, unknown> = {}

    // Applied before any rendering, so a reload starts at the persisted scale.
    const zoom = clampZoom(config.general.zoom)
    applyZoom(zoom)

    updates.borderSize = config.layout.border_size
    updates.showPaneHeaders = config.layout.show_pane_headers
    updates.defaultPaneWidth = config.layout.default_pane_width
    // The server's own floor is 0.05, so a hand-edited value below it would
    // let a column collapse to nothing in the local preview.
    updates.minPaneWidth = Math.max(0.05, Math.min(1, config.layout.min_pane_width))
    // A hand-edited config can hold anything here; the binding sorts and clamps
    // what it reads, so only guard against a non-array.
    updates.widthPresets = Array.isArray(config.layout.width_presets)
      ? config.layout.width_presets.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      : [0.33, 0.5, 0.66]
    updates.singlePaneFullWidth = config.layout.single_pane_full_width === true
    updates.layoutAnimations = config.layout.layout_animations
    updates.floatingDefaultWidth = Math.max(0.1, Math.min(1, Number(config.layout.floating_default_width) || 0.46))
    updates.floatingDefaultHeight = Math.max(0.1, Math.min(1, Number(config.layout.floating_default_height) || 0.52))
    updates.tabBarMode = config.layout.tab_bar_mode === 'floating' ? 'floating' : 'normal'
    updates.statusBarMode = config.layout.status_bar_mode === 'floating' ? 'floating' : 'normal'
    updates.activePaneOpacity = a.active_pane_opacity
    updates.inactivePaneOpacity = a.inactive_pane_opacity
    // A CSS-var reference is never a picked color; older builds persisted one
    // here as the default, which would render as an invalid border color.
    const pickedColor = (value: string) => (value.includes('var(') ? '' : value)
    updates.activeBorderColor = pickedColor(a.active_border_color)
    updates.inactiveBorderColor = pickedColor(a.inactive_border_color)
    updates.backgroundColor = a.sidebar_background_color
    updates.paneBackgroundColor = a.pane_background_color
    updates.layoutBackground = a.background
    updates.transparentBackground = a.transparent_background === true
    const alpha = Number(a.transparent_background_alpha)
    updates.transparentBackgroundAlpha = Number.isFinite(alpha)
      ? Math.max(0.05, Math.min(1, alpha))
      : 0.5
    const configuredLeaderHintMode = config.general.leaderHintMode
    updates.leaderHintMode = configuredLeaderHintMode === 'disabled' || configuredLeaderHintMode === 'full'
      ? configuredLeaderHintMode
      : 'compact'
    const configuredTimeout = config.general.sequenceTimeoutMs
    updates.sequenceTimeoutMs = typeof configuredTimeout === 'number' && Number.isFinite(configuredTimeout)
      ? Math.max(0, Math.round(configuredTimeout))
      : DEFAULT_SEQUENCE_TIMEOUT_MS

    useSettingsStore.setState(updates)
    useThemeStore.setState({
      mode: config.general.theme === 'light' || config.general.theme === 'system' ? config.general.theme : 'dark',
      theme: config.general.theme_id || 'default',
      overrides: config.general.color_overrides ?? NO_OVERRIDES,
      themeCssEnabled: config.general.theme_css_enabled !== false,
      customThemes: loadCustomThemes(config.general.custom_themes),
    })
    // setState rather than replaceKeymap: this is the disk -> store direction, and
    // going through the store's setter would bounce straight back to updateConfig.
    const configuredKeymap = config.general.keymap ?? {}
    const configuredProfile = config.general.keymap_profile
    let profile = configuredProfile === 'vim' || configuredProfile === 'emacs' || configuredProfile === 'custom'
      ? configuredProfile
      : (Object.keys(configuredKeymap).length > 0 ? 'custom' : 'vim')
    if (profile === 'vim' && Object.keys(configuredKeymap).length > 0) {
      profile = 'custom'
    } else if (profile === 'emacs' && Object.keys(configuredKeymap).length > 0 && !keymapsEqual(configuredKeymap, getKeymapPreset('emacs').keymap)) {
      profile = 'custom'
    }
    const keymap = profile === 'emacs' && Object.keys(configuredKeymap).length === 0
      ? { ...getKeymapPreset('emacs').keymap }
      : configuredKeymap
    useKeymapStore.setState({ keymap, profile })

    // Leader key: persisted as a spec string, parsed back to KeyChord[]
    const leaderSpec = config.general.leaderKey
    if (leaderSpec) {
      try {
        const keys = parseSpec(leaderSpec)
        if (keys.length > 0) {
          useLeaderStore.setState({ leaderKey: keys })
        }
      } catch { /* ignore malformed leader spec */ }
    }

    for (const pane of paneRegistry.getAll()) {
      // CSS `zoom` scales DOM content, but a pane that rasterizes into a canvas
      // (the terminal) derives its metrics from config instead. Hand those panes
      // a config whose terminal font scales with the app so they zoom in step.
      // The terminal stores its settings in `pane_settings.terminal`; the
      // legacy `terminal` section is still scaled for older panes.
      const storedTerminal = config.pane_settings.terminal
      const zoomedTerminal = zoom !== 1 && storedTerminal && typeof storedTerminal.font_size === 'number'
        ? { ...storedTerminal, font_size: storedTerminal.font_size * zoom }
        : storedTerminal
      const paneConfig = zoom === 1
        ? config
        : {
            ...config,
            terminal: { ...config.terminal, font_size: config.terminal.font_size * zoom },
            pane_settings: zoomedTerminal
              ? { ...config.pane_settings, terminal: zoomedTerminal }
              : config.pane_settings,
          }
      pane.onConfigChange?.(paneConfig as unknown as Record<string, unknown>)
    }
  })
}
