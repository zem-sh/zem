import { useTilingStore } from './tiling-store'
import { userApi } from '@/lib/api'

const SAVE_DEBOUNCE_MS = 500

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SessionData {
  version: 5
  focusedWs: number
  focusedTabId: number | null
  focusedPaneId: number | null
}

interface ConfigAppearance {
  background_transparency: number
  backdrop_filter: boolean
  noise_amount: number
  active_pane_opacity: number
  inactive_pane_opacity: number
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
    const { invoke } = await import('@tauri-apps/api/core')
    const toml: string = await invoke('read_config')
    if (!toml) return
    const sections = parseToml(toml)
    const appearance = sections['appearance'] as unknown as ConfigAppearance | undefined
    if (!appearance) return

    useTilingStore.setState({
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

    // Persist focus state to server via SetFocus
    await userApi.setFocus({
      focused_workspace_id: s.workspaces[s.focusedWs]?.id ?? null,
      focused_tab_id: s.workspaces[s.focusedWs]?.focusedTabId ?? null,
      focused_pane_id: s.focusedPaneId,
    })
  } catch (e) {
    console.warn('[session] save failed:', e)
  }
}

// ─── Load ─────────────────────────────────────────────────────────────────────

export async function loadSession(): Promise<SessionData | null> {
  try {
    const result = await userApi.getUserInfo()
    if (!result) return null

    // Convert server focus IDs to local store indices
    const s = useTilingStore.getState()
    let focusedWs = 0
    if (result.focused_workspace_id) {
      const idx = s.workspaces.findIndex(w => w.id === result.focused_workspace_id)
      if (idx >= 0) focusedWs = idx
    }

    let focusedTabId: number | null = null
    if (result.focused_tab_id) {
      focusedTabId = result.focused_tab_id
    }

    let focusedPaneId: number | null = null
    if (result.focused_pane_id) {
      focusedPaneId = result.focused_pane_id
    }

    return {
      version: 5,
      focusedWs,
      focusedTabId,
      focusedPaneId,
    }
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
    await userApi.setFocus({
      focused_workspace_id: null,
      focused_tab_id: null,
      focused_pane_id: null,
    })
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
