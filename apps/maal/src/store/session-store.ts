import { invoke } from '@tauri-apps/api/core'
import { paneMetaRegistry } from '@maal/pane'
import { useTilingStore, newUuid, type Workspace } from './tiling-store'

const SESSION_ID = 'default'
const SAVE_DEBOUNCE_MS = 500

export interface PersistedPane {
  uuid: string
  kind: string
  title: string
  cwd?: string
}

export interface PersistedTile {
  uuid: string
  panes: PersistedPane[]
  focusedPane: number
  paneHeights: number[]
}

export interface PersistedWorkspace {
  uuid: string
  name: string
  customName: boolean
  tiles: PersistedTile[]
  tileWidths: number[]
  focusedTile: number
}

export interface SessionData {
  version: 1
  workspaces: PersistedWorkspace[]
  focusedWs: number
  focusedPaneUuid: string | null
  appearance: {
    padding: number
    borderRadius: number
    backgroundTransparency: number
    backdropFilter: boolean
    noiseAmount: number
    activePaneOpacity: number
    inactivePaneOpacity: number
  }
}

export function serializeSession(): SessionData {
  const s = useTilingStore.getState()
  return {
    version: 1,
    workspaces: s.workspaces.map(w => ({
      uuid: w.uuid,
      name: w.name,
      customName: w.customName,
      tiles: w.tiles.map(t => ({
        uuid: t.uuid,
        panes: t.panes.map(p => ({
          uuid: p.uuid,
          kind: p.kind,
          title: p.title,
          cwd: (paneMetaRegistry.get(p.uuid) as { cwd?: string } | undefined)?.cwd,
        })),
        focusedPane: t.focusedPane,
        paneHeights: [...t.paneHeights],
      })),
      tileWidths: [...w.tileWidths],
      focusedTile: w.focusedTile,
    })),
    focusedWs: s.focusedWs,
    focusedPaneUuid: s.focusedPaneUuid,
    appearance: {
      padding: s.padding,
      borderRadius: s.borderRadius,
      backgroundTransparency: s.backgroundTransparency,
      backdropFilter: s.backdropFilter,
      noiseAmount: s.noiseAmount,
      activePaneOpacity: s.activePaneOpacity,
      inactivePaneOpacity: s.inactivePaneOpacity,
    },
  }
}

export function loadSessionIntoStore(data: SessionData): void {
  const workspaces: Workspace[] = data.workspaces.map(w => ({
    uuid: w.uuid || newUuid(),
    name: w.name,
    customName: w.customName,
    tiles: w.tiles.map(t => ({
      uuid: t.uuid || newUuid(),
      panes: t.panes.map(p => ({
        uuid: p.uuid || newUuid(),
        kind: p.kind,
        title: p.title,
      })),
      focusedPane: t.focusedPane,
      paneHeights: t.paneHeights,
    })),
    tileWidths: w.tileWidths,
    focusedTile: w.focusedTile,
  })) as Workspace[]

  // Restore pane metadata (cwd, scrollback)
  for (const ws of data.workspaces) {
    for (const tile of ws.tiles) {
      for (const pane of tile.panes) {
        const meta: Record<string, unknown> = {}
        if (pane.cwd) meta.cwd = pane.cwd
        paneMetaRegistry.set(pane.uuid, meta)
      }
    }
  }

  const focusedPaneUuid = data.focusedPaneUuid
    ?? workspaces[data.focusedWs]?.tiles[workspaces[data.focusedWs]?.focusedTile ?? 0]?.panes[0]?.uuid
    ?? null

  useTilingStore.setState({
    workspaces,
    focusedWs: data.focusedWs,
    focusedPaneUuid,
    padding: data.appearance.padding,
    borderRadius: data.appearance.borderRadius,
    backgroundTransparency: data.appearance.backgroundTransparency,
    backdropFilter: data.appearance.backdropFilter,
    noiseAmount: data.appearance.noiseAmount,
    activePaneOpacity: data.appearance.activePaneOpacity ?? 100,
    inactivePaneOpacity: data.appearance.inactivePaneOpacity ?? 60,
  })

  document.documentElement.style.setProperty('--radius', `${data.appearance.borderRadius}px`)
}

async function saveScrollback(paneUuid: string, text: string): Promise<void> {
  try {
    await invoke('write_session_file', { name: `scrollback-${paneUuid}`, data: text })
  } catch {
    // ignore
  }
}

async function loadScrollback(paneUuid: string): Promise<string | null> {
  try {
    const text: string = await invoke('read_session_file', { name: `scrollback-${paneUuid}` })
    return text || null
  } catch {
    return null
  }
}

export async function saveSession(): Promise<void> {
  try {
    // Save layout
    const data = serializeSession()
    const json = JSON.stringify(data, null, 2)
    await invoke('write_session_file', { name: SESSION_ID, data: json })

    // Save scrollback for any panes that have it
    for (const ws of data.workspaces) {
      for (const tile of ws.tiles) {
        for (const pane of tile.panes) {
          const meta = paneMetaRegistry.get(pane.uuid) as { scrollback?: string } | undefined
          if (meta?.scrollback) {
            await saveScrollback(pane.uuid, meta.scrollback)
          }
        }
      }
    }
  } catch (e) {
    console.warn('[session] save failed:', e)
  }
}

export async function loadSession(): Promise<SessionData | null> {
  try {
    const json: string = await invoke('read_session_file', { name: SESSION_ID })
    const data = JSON.parse(json) as SessionData
    if (data.version === 1) return data
    return null
  } catch {
    return null
  }
}

export async function loadScrollbacks(data: SessionData): Promise<void> {
  for (const ws of data.workspaces) {
    for (const tile of ws.tiles) {
      for (const pane of tile.panes) {
        const scrollback = await loadScrollback(pane.uuid)
        if (scrollback) {
          const existing = (paneMetaRegistry.get(pane.uuid) as Record<string, unknown>) ?? {}
          paneMetaRegistry.set(pane.uuid, { ...existing, scrollback })
        }
      }
    }
  }
}

export async function deleteSession(): Promise<void> {
  try {
    await invoke('delete_session_file', { name: SESSION_ID })
  } catch {
    // ignore
  }
}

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
