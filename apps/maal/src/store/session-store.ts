import { useTilingStore } from './tiling-store'
import { serverApi, sessionApi } from '@/lib/api'
import { invoke } from '@tauri-apps/api/core'

const SESSION_ID = 'local'
const SAVE_DEBOUNCE_MS = 500

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SessionData {
  version: 4
  servers: Array<{
    id: number
    uuid: string
    name: string
    host: string
    port: number
    is_local: boolean
  }>
  focusedWs: number
  focusedPaneId: number | null
}

interface ConfigAppearance {
  padding: number
  background_transparency: number
  backdrop_filter: boolean
  noise_amount: number
  active_pane_opacity: number
  inactive_pane_opacity: number
}

// ─── CLI bridge ───────────────────────────────────────────────────────────────

async function runCli<T>(args: string[]): Promise<T> {
  const output = await invoke<string>('run_maal_cli', { args })
  return JSON.parse(output) as T
}

async function runCliVoid(args: string[]): Promise<void> {
  await invoke<string>('run_maal_cli', { args })
}

// ─── Config ───────────────────────────────────────────────────────────────────

function parseToml(text: string): Record<string, Record<string, unknown>> {
  const sections: Record<string, Record<string, unknown>> = {}
  let currentSection = ''
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const sectionMatch = trimmed.match(/^\[(.+)\]$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1]
      sections[currentSection] = {}
      continue
    }
    const kvMatch = trimmed.match(/^(\w+)\s*=\s*(.+)$/)
    if (kvMatch && currentSection) {
      let val: unknown = kvMatch[2].trim()
      if (val === 'true') val = true
      else if (val === 'false') val = false
      else if (/^\d+$/.test(val as string)) val = parseInt(val as string, 10)
      else if (/^".*"$/.test(val as string)) val = (val as string).slice(1, -1)
      sections[currentSection][kvMatch[1]] = val
    }
  }
  return sections
}

export async function loadAppearanceFromConfig(): Promise<void> {
  try {
    const toml: string = await invoke('read_config')
    if (!toml) return
    const sections = parseToml(toml)
    const appearance = sections['appearance'] as unknown as ConfigAppearance | undefined
    if (!appearance) return

    useTilingStore.setState({
      padding: appearance.padding ?? 2,
      backgroundTransparency: appearance.background_transparency ?? 100,
      backdropFilter: appearance.backdrop_filter ?? true,
      noiseAmount: appearance.noise_amount ?? 16,
      activePaneOpacity: appearance.active_pane_opacity ?? 100,
      inactivePaneOpacity: appearance.inactive_pane_opacity ?? 60,
    })

    document.documentElement.style.setProperty(
      '--app-bg-pct',
      `${appearance.background_transparency ?? 100}%`,
    )
  } catch (e) {
    console.warn('[config] load appearance failed:', e)
  }
}

// ─── Save ─────────────────────────────────────────────────────────────────────

export async function saveSession(): Promise<void> {
  try {
    const s = useTilingStore.getState()

    // Scrollback is now saved server-side via Postgres, no need to save here

    let servers: SessionData['servers'] = []
    try {
      servers = await serverApi.list()
    } catch {
      // Server unreachable
    }

    const data: SessionData = {
      version: 4,
      servers,
      focusedWs: s.focusedWs,
      focusedPaneId: s.focusedPaneId,
    }

    const json = JSON.stringify(data)
    await sessionApi.save(SESSION_ID, json, s.focusedWs, s.focusedPaneId ?? undefined)
  } catch (e) {
    console.warn('[session] save failed:', e)
  }
}

// ─── Load ─────────────────────────────────────────────────────────────────────

export async function loadSession(): Promise<SessionData | null> {
  try {
    const result: { data: string; focused_ws: number; focused_pane_id?: number } = await runCli(['session', 'load', '--server', SESSION_ID, '--json'])
    if (!result || !result.data || result.data === 'null' || result.data === '{}') return null
    const data = JSON.parse(result.data) as SessionData
    if (data.version === 4) return data
    // Migrate older versions — return null, will re-fetch from server
    return null
  } catch {
    return null
  }
}

export async function loadSessionIntoStore(data: SessionData): Promise<void> {
  const focusedPaneId = data.focusedPaneId ?? null

  useTilingStore.setState({
    focusedWs: data.focusedWs,
    focusedPaneId,
  })

  // Load appearance from config.toml
  await loadAppearanceFromConfig()
}

// ─── Delete ───────────────────────────────────────────────────────────────────

export async function deleteSession(): Promise<void> {
  try {
    await runCliVoid(['session', 'save', '--server', SESSION_ID, '--data', '{}'])
  } catch {
    // ignore
  }
}

// ─── Auto-save ────────────────────────────────────────────────────────────────

let debounceTimer: ReturnType<typeof setTimeout> | null = null

export function scheduleSave(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    saveSession()
  }, SAVE_DEBOUNCE_MS)
}

export function setupAutoSave(): () => void {
  const unsub = useTilingStore.subscribe(() => {
    scheduleSave()
  })
  return () => {
    unsub()
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
  }
}
