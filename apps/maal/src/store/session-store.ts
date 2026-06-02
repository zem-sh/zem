import { invoke } from '@tauri-apps/api/core'
import { paneMeta } from '@maal/terminal-pane'
import { useTilingStore, newUuid, type Workspace } from './tiling-store'

const SESSION_ID = 'default'
const SAVE_DEBOUNCE_MS = 500

export interface PersistedPane {
  id: number
  uuid: string
  kind: string
  title: string
  cwd?: string
}

export interface PersistedTile {
  id: number
  panes: PersistedPane[]
  focusedPane: number
  paneHeights: number[]
}

export interface PersistedWorkspace {
  id: number
  uuid?: string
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
  focusedPaneId: number | null
  appearance: {
    padding: number
    borderRadius: number
    backgroundTransparency: number
    backdropFilter: boolean
    noiseAmount: number
  }
}

export function serializeSession(): SessionData {
  const s = useTilingStore.getState()
  return {
    version: 1,
    workspaces: s.workspaces.map(w => ({
      id: w.id,
      uuid: w.uuid,
      name: w.name,
      customName: w.customName,
      tiles: w.tiles.map(t => ({
        id: t.id,
        panes: t.panes.map(p => ({
          id: p.id,
          uuid: p.uuid,
          kind: p.kind,
          title: p.title,
          cwd: paneMeta.get(p.id)?.cwd,
        })),
        focusedPane: t.focusedPane,
        paneHeights: [...t.paneHeights],
      })),
      tileWidths: [...w.tileWidths],
      focusedTile: w.focusedTile,
    })),
    focusedWs: s.focusedWs,
    focusedPaneId: s.focusedPaneId,
    appearance: {
      padding: s.padding,
      borderRadius: s.borderRadius,
      backgroundTransparency: s.backgroundTransparency,
      backdropFilter: s.backdropFilter,
      noiseAmount: s.noiseAmount,
    },
  }
}

export function loadSessionIntoStore(data: SessionData): void {
  const workspaces: Workspace[] = data.workspaces.map(w => ({
    id: w.id,
    uuid: w.uuid || newUuid(),
    name: w.name,
    customName: w.customName,
    tiles: w.tiles.map(t => ({
      id: t.id,
      panes: t.panes.map(p => ({
        id: p.id,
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
        const meta: { cwd?: string } = {}
        if (pane.cwd) meta.cwd = pane.cwd
        paneMeta.set(pane.id, meta)
      }
    }
  }

  const focusedPaneId = data.focusedPaneId
    ?? workspaces[data.focusedWs]?.tiles[workspaces[data.focusedWs]?.focusedTile ?? 0]?.panes[0]?.id
    ?? null

  useTilingStore.setState({
    workspaces,
    focusedWs: data.focusedWs,
    focusedPaneId,
    padding: data.appearance.padding,
    borderRadius: data.appearance.borderRadius,
    backgroundTransparency: data.appearance.backgroundTransparency,
    backdropFilter: data.appearance.backdropFilter,
    noiseAmount: data.appearance.noiseAmount,
  })
}

async function saveScrollback(paneId: number, text: string): Promise<void> {
  try {
    await invoke('write_session_file', { name: `scrollback-${paneId}`, data: text })
  } catch {
    // ignore
  }
}

async function loadScrollback(paneId: number): Promise<string | null> {
  try {
    const text: string = await invoke('read_session_file', { name: `scrollback-${paneId}` })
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
          const meta = paneMeta.get(pane.id)
          if (meta?.scrollback) {
            await saveScrollback(pane.id, meta.scrollback)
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
        const scrollback = await loadScrollback(pane.id)
        if (scrollback) {
          const existing = paneMeta.get(pane.id) ?? {}
          paneMeta.set(pane.id, { ...existing, scrollback })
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
