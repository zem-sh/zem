import { paneMetaRegistry } from '@maal/pane'
import { useTilingStore } from './tiling-store'
import { serverApi } from '@/lib/api'
import { invoke } from '@tauri-apps/api/core'

const SESSION_ID = 'local'
const SAVE_DEBOUNCE_MS = 500
const MAX_SCROLLBACK_BYTES = 10_000_000 // 10MB per pane

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SessionData {
  version: 3
  servers: Array<{
    uuid: string
    name: string
    host: string
    port: number
    is_local: boolean
  }>
  focusedWs: number
  focusedPaneUuid: string | null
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

function truncateScrollback(text: string): string {
  if (text.length <= MAX_SCROLLBACK_BYTES) return text
  return text.slice(text.length - MAX_SCROLLBACK_BYTES)
}

export async function saveSession(): Promise<void> {
  try {
    const s = useTilingStore.getState()

    // Save scrollbacks for all panes
    for (const ws of s.workspaces) {
      for (const tile of ws.tiles) {
        for (const pane of tile.panes) {
          const meta = paneMetaRegistry.get(pane.uuid) as { scrollback?: string } | undefined
          if (meta?.scrollback) {
            const truncated = truncateScrollback(meta.scrollback)
            paneMetaRegistry.set(pane.uuid, { scrollback: truncated })
          }
        }
      }
    }

    let servers: SessionData['servers'] = []
    try {
      servers = await serverApi.list()
    } catch {
      // Server unreachable
    }

    const data: SessionData = {
      version: 3,
      servers,
      focusedWs: s.focusedWs,
      focusedPaneUuid: s.focusedPaneUuid,
    }

    const json = JSON.stringify(data)
    await runCliVoid(['session', 'save', '--server', SESSION_ID, '--data', json])
  } catch (e) {
    console.warn('[session] save failed:', e)
  }
}

// ─── Load ─────────────────────────────────────────────────────────────────────

export async function loadSession(): Promise<SessionData | null> {
  try {
    const json: string = await runCli(['session', 'load', '--server', SESSION_ID, '--json'])
    if (!json || json === 'null' || json === '{}') return null
    const data = JSON.parse(json) as SessionData
    if (data.version === 3) return data
    // Migrate older versions — just return null, will re-fetch from server
    return null
  } catch {
    return null
  }
}

export async function loadSessionIntoStore(data: SessionData): Promise<void> {
  const focusedPaneUuid = data.focusedPaneUuid ?? null

  useTilingStore.setState({
    focusedWs: data.focusedWs,
    focusedPaneUuid,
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
