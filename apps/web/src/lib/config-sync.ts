import { paneRegistry } from '@zem/pane'
import { useSettingsStore } from '@/store/settings-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useLeaderStore } from '@/store/leader-store'
import { useThemeVariantStore } from '@/store/theme-store'
import { updateConfig, getConfig, registerStoreSync, registerConfigFallback, type ZemConfig } from './config'
import { getThemeColors } from './theme'
import { setConfigHelpers } from '@zem/terminal-pane'
import { parseSpec } from '@zem/keybinding'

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
  setConfigHelpers(updateConfig, getConfig as () => { terminal: Record<string, unknown> })

  // ── Theme-derived config fallbacks ──────────────────────────────────────────
  registerConfigFallback('appearance.pane_background_color', (config: ZemConfig) => {
    const colors = getThemeColors('default', resolveThemeMode(config))
    return colors?.['--pane'] ?? ''
  })

  registerConfigFallback('appearance.active_border_color', () => 'hsl(var(--border))')
  registerConfigFallback('appearance.inactive_border_color', () => 'hsl(var(--border))')

  // ── Store sync ──────────────────────────────────────────────────────────────
  registerStoreSync((config: ZemConfig) => {
    const a = config.appearance
    const updates: Record<string, unknown> = {}

    updates.borderSize = config.layout.border_size
    updates.showPaneHeaders = config.layout.show_pane_headers
    updates.backgroundTransparency = a.sidebar_background_transparency
    updates.noiseAmount = a.noise_amount
    updates.activePaneOpacity = a.active_pane_opacity
    updates.inactivePaneOpacity = a.inactive_pane_opacity
    updates.activeBorderColor = a.active_border_color
    updates.inactiveBorderColor = a.inactive_border_color
    updates.backgroundColor = a.sidebar_background_color
    updates.paneBackgroundColor = a.pane_background_color
    updates.layoutBackground = a.background

    useSettingsStore.setState(updates)
    useThemeVariantStore.setState({ variant: config.general.theme_variant || 'default' })
    // setState rather than replaceKeymap: this is the disk -> store direction, and
    // going through the store's setter would bounce straight back to updateConfig.
    useKeymapStore.setState({ keymap: config.general.keymap ?? {} })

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
      pane.onConfigChange?.(config as unknown as Record<string, unknown>)
    }
  })
}
