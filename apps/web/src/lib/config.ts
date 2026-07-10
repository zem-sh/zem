import { readConfig as platformReadConfig, writeConfig as platformWriteConfig } from './platform'

export interface ZemConfig {
  general: {
    theme: string
  }
  layout: {
    padding: number
    border_size: number
    show_pane_headers: boolean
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
  }
}

let syncStores: ((config: ZemConfig) => void) | null = null

export function registerStoreSync(fn: (config: ZemConfig) => void) {
  syncStores = fn
}

// ─── Config fallback callbacks ─────────────────────────────────────────────────
// When a key is not explicitly set in the TOML config file, registered fallbacks
// are called to resolve the value dynamically (e.g. from the active theme).

const configFallbacks = new Map<string, (config: ZemConfig) => unknown>()

/** Register a fallback resolver for a dot-separated config key (e.g. `appearance.pane_background_color`).
 *  The resolver receives the config being built and is called only when the key
 *  was not explicitly set in the TOML config file. */
export function registerConfigFallback(key: string, resolve: (config: ZemConfig) => unknown) {
  configFallbacks.set(key, resolve)
}

const defaultConfig: ZemConfig = {
  general: {
    theme: 'dark',
  },
  layout: {
    padding: 2,
    border_size: 1,
    show_pane_headers: true,
  },
  appearance: {
    noise_amount: 0,
    active_pane_opacity: 100,
    inactive_pane_opacity: 60,
    active_border_color: 'hsl(var(--border))',
    inactive_border_color: 'hsl(var(--border))',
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
  },
}

let currentConfig: ZemConfig = structuredClone(defaultConfig)
let saveTimeout: ReturnType<typeof setTimeout> | null = null
let initialized = false

function parseToml(text: string): ZemConfig {
  const lines = text.split('\n')
  const config = structuredClone(defaultConfig)
  let currentSection = ''
  const explicitKeys = new Set<string>()

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const sectionMatch = trimmed.match(/^\[(.+)\]$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1]!
      continue
    }

    const kvMatch = trimmed.match(/^([^=]+)=(.+)$/)
    if (kvMatch && currentSection) {
      const key = kvMatch[1]!.trim().replace(/-/g, '_')
      let value = kvMatch[2]!.trim()
      explicitKeys.add(`${currentSection}.${key}`)

      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1)
      } else if (value === 'true') {
        setConfigValue(config, currentSection, key, true)
        continue
      } else if (value === 'false') {
        setConfigValue(config, currentSection, key, false)
        continue
      } else if (value.startsWith('[')) {
        try {
          value = value.replace(/'/g, '"')
          setConfigValue(config, currentSection, key, JSON.parse(value))
          continue
        } catch { }
      } else {
        const num = Number(value)
        if (!isNaN(num)) {
          setConfigValue(config, currentSection, key, num)
          continue
        }
      }

      setConfigValue(config, currentSection, key, value)
    }
  }

  // Resolve fallbacks for keys that weren't explicitly set in TOML.
  // The resolver receives the config object being built so it can read
  // already-parsed keys like `general.theme`.
  for (const [fallbackKey, resolve] of configFallbacks) {
    if (!explicitKeys.has(fallbackKey)) {
      const [section, key] = fallbackKey.split('.', 2) as [string, string]
      if (section && key) {
        setConfigValue(config, section, key, resolve(config))
      }
    }
  }

  return config
}

function setConfigValue(config: ZemConfig, section: string, key: string, value: unknown) {
  const sectionKey = section as keyof ZemConfig
  if (config[sectionKey] && typeof config[sectionKey] === 'object') {
    ; (config[sectionKey] as Record<string, unknown>)[key] = value
  }
}

function toToml(config: ZemConfig): string {
  const lines: string[] = []

  lines.push('[general]')
  lines.push(`theme = "${config.general.theme}"`)
  lines.push('')

  lines.push('[layout]')
  lines.push(`padding = ${config.layout.padding}`)
  lines.push(`border_size = ${config.layout.border_size}`)
  lines.push(`show_pane_headers = ${config.layout.show_pane_headers}`)
  lines.push('')

  lines.push('[appearance]')
  lines.push(`noise_amount = ${config.appearance.noise_amount}`)
  lines.push(`active_pane_opacity = ${config.appearance.active_pane_opacity}`)
  lines.push(`inactive_pane_opacity = ${config.appearance.inactive_pane_opacity}`)
  lines.push(`active_border_color = "${config.appearance.active_border_color}"`)
  lines.push(`inactive_border_color = "${config.appearance.inactive_border_color}"`)
  lines.push(`pane_background_color = "${config.appearance.pane_background_color}"`)
  lines.push(`sidebar_background_color = "${config.appearance.sidebar_background_color}"`)
  lines.push(`sidebar_background_transparency = ${config.appearance.sidebar_background_transparency}`)
  lines.push(`background_type = "${config.appearance.background_type}"`)
  lines.push(`background = "${config.appearance.background}"`)
  lines.push('')

  lines.push('[terminal]')
  lines.push(`renderer = "${config.terminal.renderer}"`)
  lines.push(`font_size = ${config.terminal.font_size}`)
  lines.push(`font_family = "${config.terminal.font_family}"`)
  lines.push(`ligatures = ${config.terminal.ligatures}`)
  lines.push(`font_hinting = ${config.terminal.font_hinting}`)
  lines.push(`font_hint_target = "${config.terminal.font_hint_target}"`)
  lines.push(`selected_local_font = "${config.terminal.selected_local_font}"`)
  lines.push(`active_theme = "${config.terminal.active_theme}"`)
  lines.push(`mouse_mode = "${config.terminal.mouse_mode}"`)
  lines.push(`active_shaders = ${JSON.stringify(config.terminal.active_shaders)}`)

  return lines.join('\n')
}

function migrateFromLocalStorage(): ZemConfig | null {
  const config = structuredClone(defaultConfig)
  let migrated = false

  const theme = localStorage.getItem('vite-ui-theme')
  if (theme) {
    config.general.theme = theme
    migrated = true
  }

  const layoutRaw = localStorage.getItem('zem-layout-settings')
  if (layoutRaw) {
    try {
      const layout = JSON.parse(layoutRaw)
      if (layout.padding !== undefined) { config.layout.padding = layout.padding; migrated = true }
      if (layout.borderSize !== undefined) { config.layout.border_size = layout.borderSize; migrated = true }
      if (layout.backgroundTransparency !== undefined) { config.appearance.sidebar_background_transparency = layout.backgroundTransparency; migrated = true }
      if (layout.noiseAmount !== undefined) { config.appearance.noise_amount = layout.noiseAmount; migrated = true }
      if (layout.activePaneOpacity !== undefined) { config.appearance.active_pane_opacity = layout.activePaneOpacity; migrated = true }
      if (layout.inactivePaneOpacity !== undefined) { config.appearance.inactive_pane_opacity = layout.inactivePaneOpacity; migrated = true }
      if (layout.activeBorderColor !== undefined) { config.appearance.active_border_color = layout.activeBorderColor; migrated = true }
      if (layout.inactiveBorderColor !== undefined) { config.appearance.inactive_border_color = layout.inactiveBorderColor; migrated = true }
    } catch { }
  }

  if (migrated) {
    localStorage.removeItem('vite-ui-theme')
    localStorage.removeItem('zem-layout-settings')
    return config
  }

  return null
}

export async function initConfig(): Promise<ZemConfig> {
  if (initialized) return currentConfig

  try {
    const toml = await platformReadConfig()
    if (toml) {
      currentConfig = parseToml(toml)
    } else {
      const migrated = migrateFromLocalStorage()
      if (migrated) {
        currentConfig = migrated
        await saveConfig()
      }
    }
  } catch {
    const migrated = migrateFromLocalStorage()
    if (migrated) {
      currentConfig = migrated
    }
  }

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
let syncingFromConfig = false
let reloadTimeout: ReturnType<typeof setTimeout> | null = null

export function updateConfig(section: string, key: string, value: unknown) {
  if (syncingFromExternal || syncingFromConfig) return
  const oldValue = (currentConfig as unknown as Record<string, Record<string, unknown>>)[section]![key]
  if (oldValue === value) return
    ; (currentConfig as unknown as Record<string, Record<string, unknown>>)[section]![key] = value
  scheduleSave()
}

export function reloadConfig(): void {
  if (reloadTimeout) clearTimeout(reloadTimeout)
  reloadTimeout = setTimeout(async () => {
    try {
      const toml = await platformReadConfig()
      if (toml) {
        currentConfig = parseToml(toml)
        syncingFromExternal = true
        if (syncStores) {
          syncStores(currentConfig)
        }
        syncingFromExternal = false
      }
    } catch { }
  }, 100)
}

function scheduleSave() {
  if (saveTimeout) clearTimeout(saveTimeout)
  saveTimeout = setTimeout(async () => {
    try {
      const toml = toToml(currentConfig)
      await platformWriteConfig(toml)
    } catch (e) {
      console.error('Failed to save config:', e)
    }
  }, 300)
}

export async function saveConfig(): Promise<void> {
  if (saveTimeout) clearTimeout(saveTimeout)
  try {
    const toml = toToml(currentConfig)
    await platformWriteConfig(toml)
  } catch (e) {
    console.error('Failed to save config:', e)
  }
}
