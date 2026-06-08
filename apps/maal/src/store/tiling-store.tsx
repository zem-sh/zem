import { create } from 'zustand'
import { paneRegistry } from '@maal/pane'
import { updateConfig } from '@/lib/config'
import { workspaceApi, paneApi, serverApi, getLocalServerUuid } from '@/lib/api'

// ─── Types ────────────────────────────────────────────────────────────────────

export type PaneKind = string

export interface Pane {
  uuid: string
  title: string
  kind: PaneKind
}

export interface Tile {
  uuid: string
  panes: Pane[]
  focusedPane: number
  paneHeights: number[]
}

export interface Workspace {
  uuid: string
  name: string
  customName: boolean
  tiles: Tile[]
  tileWidths: number[]
  focusedTile: number
}

export type DropZone = 'top' | 'bottom' | 'left' | 'right'

export interface PaneDragTarget {
  wsIdx: number
  tileIdx: number
  paneIdx: number
  zone: DropZone
}

export interface DragState {
  wsIdx: number
  tileIdx: number
  paneIdx: number
}

export interface PaneResizeDrag {
  wsIdx: number
  tileIdx: number
  paneIdx: number
  startY: number
  startHeights: number[]
}

export interface TileResizeDrag {
  wsIdx: number
  tileIdx: number
  startX: number
  startWidth: number
}

// ─── Short UUID ───────────────────────────────────────────────────────────────

const UUID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const UUID_LEN = 8

export const newUuid = (): string => {
  const buf = new Uint8Array(UUID_LEN)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf)
  } else {
    for (let i = 0; i < UUID_LEN; i++) buf[i] = Math.floor(Math.random() * 256)
  }
  let out = ''
  for (let i = 0; i < UUID_LEN; i++) out += UUID_ALPHABET[buf[i]! % UUID_ALPHABET.length]
  return out
}

export const paneHasUuid = (uuid: string, exceptWsIdx?: number): boolean => {
  const { workspaces } = useTilingStore.getState()
  for (let wi = 0; wi < workspaces.length; wi++) {
    if (exceptWsIdx !== undefined && wi === exceptWsIdx) continue
    for (const t of workspaces[wi]!.tiles) {
      for (const p of t.panes) {
        if (p.uuid === uuid) return true
      }
    }
  }
  return false
}

// ─── Factory helpers ──────────────────────────────────────────────────────────

const paneTitleForKind = (kind: PaneKind): string => paneRegistry.getTitle(kind)

export const makePane = (kind: PaneKind = 'terminal', title?: string): Pane => ({
  uuid: newUuid(),
  title: title ?? paneTitleForKind(kind),
  kind,
})

export const makeTile = (kind: PaneKind = 'terminal'): Tile => {
  const pane = makePane(kind)
  return { uuid: newUuid(), panes: [pane], focusedPane: 0, paneHeights: [1] }
}

export const makeWorkspace = (idx: number): Workspace => {
  const tile = makeTile()
  return {
    uuid: newUuid(),
    name: `WS ${idx + 1}`,
    customName: false,
    tiles: [tile],
    tileWidths: [1],
    focusedTile: 0,
  }
}

// ─── Store interface ──────────────────────────────────────────────────────────

interface TilingState {
  workspaces: Workspace[]
  focusedWs: number
  focusedPaneUuid: string | null

  // Layout options
  padding: number
  borderSize: number

  // Appearance options
  backgroundTransparency: number
  backdropFilter: boolean
  noiseAmount: number
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  inactiveBorderColor: string
  backgroundColor: string
  paneBackgroundColor: string

  // Drag state
  dragState: DragState | null
  dragTarget: PaneDragTarget | null
  paneResizeDrag: PaneResizeDrag | null
  tileResizeDrag: TileResizeDrag | null

  // ── Workspace actions
  newWorkspace: () => void
  closeWorkspace: (wsIdx: number) => void
  renameWorkspace: (wsIdx: number, name: string) => void
  selectWorkspace: (wsIdx: number) => void

  // ── Tile actions
  newTile: (kind?: PaneKind) => void
  closeTile: (wsIdx: number, tileIdx: number) => void

  // ── Pane actions
  splitDown: (wsIdx: number, tileIdx: number, kind?: PaneKind) => void
  closePane: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  focusPane: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  focusPaneByUuid: (paneUuid: string) => void

  // ── Resize actions
  setPaneResizeDrag: (drag: PaneResizeDrag | null) => void
  setTileResizeDrag: (drag: TileResizeDrag | null) => void
  applyPaneResize: (wsIdx: number, tileIdx: number, paneIdx: number, a: number, b: number) => void
  applyTileResize: (wsIdx: number, tileIdx: number, width: number) => void
  adjustPaneHeight: (wsIdx: number, tileIdx: number, paneIdx: number, delta: number) => void

  // ── Pane reorder actions
  movePaneUp: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  movePaneDown: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  movePaneLeft: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  movePaneRight: (wsIdx: number, tileIdx: number, paneIdx: number) => void

  // ── Layout actions
  setPadding: (v: number) => void
  setBorderSize: (v: number) => void

  // ── Appearance actions
  setBackgroundTransparency: (v: number) => void
  setBackdropFilter: (v: boolean) => void
  setNoiseAmount: (v: number) => void
  setActivePaneOpacity: (v: number) => void
  setInactivePaneOpacity: (v: number) => void
  setActiveBorderColor: (v: string) => void
  setInactiveBorderColor: (v: string) => void
  setBackgroundColor: (v: string) => void
  setPaneBackgroundColor: (v: string) => void

  // ── Drag & drop
  setDragState: (drag: DragState | null) => void
  setDragTarget: (target: PaneDragTarget | null) => void
  dropPane: () => void

  // ── Overview
  overviewOpen: boolean
  overviewSelection: { wsIdx: number; tileIdx: number; paneIdx: number } | null
  toggleOverview: () => void
  openOverview: () => void
  closeOverview: (commit?: boolean) => void
  setOverviewSelection: (sel: { wsIdx: number; tileIdx: number; paneIdx: number } | null) => void
  moveOverviewSelection: (axis: 'ws' | 'tile' | 'pane', dir: -1 | 1) => void
  selectPrevWorkspace: () => void
  selectNextWorkspace: () => void
  selectWorkspaceByIndex: (idx: number) => void

  // ── Server sync
  refreshFromServer: () => Promise<void>
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useTilingStore = create<TilingState>((set, get) => ({
  workspaces: [],
  focusedWs: 0,
  focusedPaneUuid: null,
  padding: 2,
  borderSize: 1,
  backgroundTransparency: 100,
  backdropFilter: false,
  noiseAmount: 0,
  activePaneOpacity: 100,
  inactivePaneOpacity: 60,
  activeBorderColor: 'hsl(var(--border))',
  inactiveBorderColor: 'hsl(var(--border))',
  backgroundColor: '',
  paneBackgroundColor: '',
  dragState: null,
  dragTarget: null,
  paneResizeDrag: null,
  tileResizeDrag: null,
  overviewOpen: false,
  overviewSelection: null,

  // ── Workspace ─────────────────────────────────────────────────────────────

  newWorkspace: async () => {
    try {
      const serverUuid = await getLocalServerUuid()
      await workspaceApi.create(serverUuid, `WS ${get().workspaces.length + 1}`)
      await get().refreshFromServer()
    } catch (e) {
      console.error('Failed to create workspace:', e)
    }
  },

  closeWorkspace: async (wsIdx) => {
    const ws = get().workspaces[wsIdx]
    if (!ws) return
    try {
      await workspaceApi.delete(ws.uuid)
      await get().refreshFromServer()
    } catch (e) {
      console.error('Failed to delete workspace:', e)
    }
  },

  renameWorkspace: async (wsIdx, name) => {
    const ws = get().workspaces[wsIdx]
    if (!ws) return
    try {
      await workspaceApi.update(ws.uuid, name)
      await get().refreshFromServer()
    } catch (e) {
      console.error('Failed to rename workspace:', e)
    }
  },

  selectWorkspace: (wsIdx) =>
    set(s => {
      const ws = s.workspaces[wsIdx]
      if (!ws) return s
      const tile = ws.tiles[ws.focusedTile]
      const pane = tile?.panes[tile.focusedPane]
      return { focusedWs: wsIdx, focusedPaneUuid: pane?.uuid ?? null }
    }),

  // ── Tile ──────────────────────────────────────────────────────────────────

  newTile: async (kind = 'terminal') => {
    const ws = get().workspaces[get().focusedWs]
    if (!ws) return
    try {
      const tileCount = ws.tiles.length
      const created = await paneApi.create({
        workspace_uuid: ws.uuid,
        kind,
        name: paneTitleForKind(kind),
        width: 0.5,
        height: 1,
        position: tileCount,
        tile_index: tileCount,
        pane_index: 0,
      })
      await get().refreshFromServer()
      get().focusPaneByUuid(created.uuid)
    } catch (e) {
      console.error('Failed to create tile:', e)
    }
  },

  closeTile: async (wsIdx, tileIdx) => {
    const ws = get().workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    if (!tile) return
    // Delete all panes in this tile
    for (const pane of tile.panes) {
      try { await paneApi.delete(pane.uuid) } catch { /* ignore */ }
    }
    await get().refreshFromServer()
  },

  // ── Pane ──────────────────────────────────────────────────────────────────

  splitDown: async (wsIdx, tileIdx, kind?: PaneKind) => {
    const ws = get().workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    if (!ws || !tile) return
    const effectiveKind = kind ?? tile.panes[tile.focusedPane]?.kind ?? 'terminal'
    try {
      const paneCount = tile.panes.length
      const created = await paneApi.create({
        workspace_uuid: ws.uuid,
        kind: effectiveKind,
        name: paneTitleForKind(effectiveKind),
        width: 1,
        height: 1,
        position: paneCount,
        tile_index: tileIdx,
        pane_index: paneCount,
      })
      await get().refreshFromServer()
      get().focusPaneByUuid(created.uuid)
    } catch (e) {
      console.error('Failed to split pane:', e)
    }
  },

  closePane: async (wsIdx, tileIdx, paneIdx) => {
    const ws = get().workspaces[wsIdx]
    const pane = ws?.tiles[tileIdx]?.panes[paneIdx]
    if (!pane) return
    try {
      await paneApi.delete(pane.uuid)
      await get().refreshFromServer()
    } catch (e) {
      console.error('Failed to delete pane:', e)
    }
  },

  focusPane: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const pane = s.workspaces[wsIdx]?.tiles[tileIdx]?.panes[paneIdx]
      if (!pane) return s
      return {
        focusedWs: wsIdx,
        focusedPaneUuid: pane.uuid,
        workspaces: s.workspaces.map((w, wi) =>
          wi !== wsIdx
            ? w
            : {
              ...w,
              focusedTile: tileIdx,
              tiles: w.tiles.map((t, ti) =>
                ti !== tileIdx ? t : { ...t, focusedPane: paneIdx },
              ),
            },
        ),
      }
    }),

  focusPaneByUuid: (paneUuid) =>
    set(s => {
      if (s.focusedPaneUuid === paneUuid) return s
      for (let wi = 0; wi < s.workspaces.length; wi++) {
        const w = s.workspaces[wi]
        if (!w) continue
        for (let ti = 0; ti < w.tiles.length; ti++) {
          const t = w.tiles[ti]
          if (!t) continue
          for (let pi = 0; pi < t.panes.length; pi++) {
            if (t.panes[pi].uuid === paneUuid) {
              return {
                focusedWs: wi,
                focusedPaneUuid: paneUuid,
                workspaces: s.workspaces.map((w2, wi2) =>
                  wi2 !== wi
                    ? w2
                    : {
                      ...w2,
                      focusedTile: ti,
                      tiles: w2.tiles.map((t2, ti2) =>
                        ti2 !== ti ? t2 : { ...t2, focusedPane: pi },
                      ),
                    },
                ),
              }
            }
          }
        }
      }
      return s
    }),

  // ── Resize ────────────────────────────────────────────────────────────────

  setPaneResizeDrag: (drag) => set({ paneResizeDrag: drag }),
  setTileResizeDrag: (drag) => set({ tileResizeDrag: drag }),

  applyPaneResize: (wsIdx, tileIdx, paneIdx, a, b) => {
    set(s => ({
      workspaces: s.workspaces.map((w, wi) =>
        wi !== wsIdx
          ? w
          : {
            ...w,
            tiles: w.tiles.map((t, ti) => {
              if (ti !== tileIdx) return t
              const paneHeights = [...t.paneHeights]
              paneHeights[paneIdx] = a
              paneHeights[paneIdx + 1] = b
              return { ...t, paneHeights }
            }),
          },
      ),
    }))
    // Sync to server (fire and forget)
    const s = get()
    const ws = s.workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    const pane = tile?.panes[paneIdx]
    const adjPane = tile?.panes[paneIdx + 1]
    if (pane) paneApi.update(pane.uuid, { height: a }).catch(() => { })
    if (adjPane) paneApi.update(adjPane.uuid, { height: b }).catch(() => { })
  },

  applyTileResize: (wsIdx, tileIdx, width) => {
    set(s => ({
      workspaces: s.workspaces.map((w, wi) => {
        if (wi !== wsIdx) return w
        const tileWidths = [...w.tileWidths]
        tileWidths[tileIdx] = width
        return { ...w, tileWidths }
      }),
    }))
    // Sync to server (fire and forget)
    const s = get()
    const ws = s.workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    const firstPane = tile?.panes[0]
    if (firstPane) paneApi.update(firstPane.uuid, { width }).catch(() => { })
  },

  adjustPaneHeight: (wsIdx, tileIdx, paneIdx, delta) =>
    set(s => ({
      workspaces: s.workspaces.map((w, wi) =>
        wi !== wsIdx ? w : {
          ...w,
          tiles: w.tiles.map((t, ti) => {
            if (ti !== tileIdx) return t
            const h = [...t.paneHeights]
            if (h.length < 2) return t
            const total = h.reduce((a, b) => a + b, 0)
            const min = total * 0.1
            const adj = paneIdx < h.length - 1 ? paneIdx + 1 : paneIdx - 1
            const newVal = h[paneIdx] + delta
            if (newVal < min || h[adj] - delta < min) return t
            h[paneIdx] = newVal
            h[adj] -= delta
            return { ...t, paneHeights: h }
          }),
        },
      ),
    })),

  // ── Layout ────────────────────────────────────────────────────────────────

  setPadding: (v) => { updateConfig('layout', 'padding', v); set({ padding: v }) },
  setBorderSize: (v) => { updateConfig('layout', 'border_size', v); set({ borderSize: v }) },

  setBackgroundTransparency: (v) => { updateConfig('appearance', 'background_transparency', v); set({ backgroundTransparency: v }) },
  setBackdropFilter: (v) => { updateConfig('appearance', 'backdrop_filter', v); set({ backdropFilter: v }) },
  setNoiseAmount: (v) => { updateConfig('appearance', 'noise_amount', v); set({ noiseAmount: v }) },
  setActivePaneOpacity: (v) => { updateConfig('appearance', 'active_pane_opacity', v); set({ activePaneOpacity: v }) },
  setInactivePaneOpacity: (v) => { updateConfig('appearance', 'inactive_pane_opacity', v); set({ inactivePaneOpacity: v }) },
  setActiveBorderColor: (v) => { updateConfig('appearance', 'active_border_color', v); set({ activeBorderColor: v }) },
  setInactiveBorderColor: (v) => { updateConfig('appearance', 'inactive_border_color', v); set({ inactiveBorderColor: v }) },
  setBackgroundColor: (v) => { updateConfig('appearance', 'background_color', v); set({ backgroundColor: v }) },
  setPaneBackgroundColor: (v) => { updateConfig('appearance', 'pane_background_color', v); set({ paneBackgroundColor: v }) },

  // ── Drag & drop ───────────────────────────────────────────────────────────

  setDragState: (drag) => set({ dragState: drag }),
  setDragTarget: (target) => set({ dragTarget: target }),

  dropPane: () => {
    const { dragState, dragTarget, workspaces } = get()
    if (!dragState || !dragTarget) {
      set({ dragState: null, dragTarget: null })
      return
    }

    const { wsIdx: sWs, tileIdx: sTile, paneIdx: sPane } = dragState
    const { wsIdx: tWs, tileIdx: tTile, paneIdx: tPane, zone } = dragTarget

    if (sWs === tWs && sTile === tTile && sPane === tPane && zone === 'top') {
      set({ dragState: null, dragTarget: null })
      return
    }

    const next: Workspace[] = workspaces.map(w => ({
      ...w,
      tiles: w.tiles.map(t => ({
        ...t,
        panes: [...t.panes],
        paneHeights: [...t.paneHeights],
      })),
      tileWidths: [...w.tileWidths],
    }))

    // Extract pane from source
    const srcTile = next[sWs].tiles[sTile]
    const [movedPane] = srcTile.panes.splice(sPane, 1)
    srcTile.paneHeights.splice(sPane, 1)
    if (srcTile.focusedPane >= srcTile.panes.length)
      srcTile.focusedPane = Math.max(0, srcTile.panes.length - 1)

    // Remove empty tile if possible
    const srcTileRemoved = srcTile.panes.length === 0 && next[sWs].tiles.length > 1
    if (srcTileRemoved) {
      next[sWs].tiles.splice(sTile, 1)
      next[sWs].tileWidths.splice(sTile, 1)
      next[sWs].focusedTile = Math.min(next[sWs].focusedTile, next[sWs].tiles.length - 1)
    } else if (srcTile.panes.length === 0) {
      srcTile.panes.push(makePane())
      srcTile.paneHeights = [1]
    }

    // Adjust target tile index after potential removal
    let adjTTile = tTile
    if (sWs === tWs && sTile < tTile && srcTileRemoved) {
      adjTTile = Math.max(0, tTile - 1)
    }

    if (zone === 'top' || zone === 'bottom') {
      const dstTile = next[tWs].tiles[adjTTile]
      if (!dstTile) { set({ dragState: null, dragTarget: null }); return }
      const insertAt = zone === 'top' ? tPane : Math.min(tPane + 1, dstTile.panes.length)
      dstTile.panes.splice(insertAt, 0, movedPane)
      dstTile.paneHeights = Array(dstTile.panes.length).fill(1)
      dstTile.focusedPane = insertAt
      next[tWs].focusedTile = adjTTile
    } else {
      const newTileObj: Tile = { uuid: newUuid(), panes: [movedPane], focusedPane: 0, paneHeights: [1] }
      const srcWidth = next[tWs].tileWidths[adjTTile] ?? 0.5
      const insertAt = zone === 'left' ? adjTTile : adjTTile + 1
      next[tWs].tiles.splice(insertAt, 0, newTileObj)
      next[tWs].tileWidths.splice(insertAt, 0, srcWidth)
      next[tWs].focusedTile = insertAt
    }

    set({ workspaces: next, focusedPaneUuid: movedPane.uuid, dragState: null, dragTarget: null })
  },

  // ── Pane reorder ─────────────────────────────────────────────────────────

  movePaneUp: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const tile = s.workspaces[wsIdx]?.tiles[tileIdx]
      if (!tile || paneIdx <= 0) return s
      const panes = [...tile.panes]
      const heights = [...tile.paneHeights]
      const tmpP = panes[paneIdx - 1]
      panes[paneIdx - 1] = panes[paneIdx]
      panes[paneIdx] = tmpP
      const tmpH = heights[paneIdx - 1]
      heights[paneIdx - 1] = heights[paneIdx]
      heights[paneIdx] = tmpH
      return {
        workspaces: s.workspaces.map((w, wi) =>
          wi !== wsIdx ? w : {
            ...w,
            tiles: w.tiles.map((t, ti) =>
              ti !== tileIdx ? t : { ...t, panes, paneHeights: heights, focusedPane: paneIdx - 1 }
            ),
          }
        ),
        focusedPaneUuid: panes[paneIdx - 1].uuid,
      }
    }),

  movePaneDown: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const tile = s.workspaces[wsIdx]?.tiles[tileIdx]
      if (!tile || paneIdx >= tile.panes.length - 1) return s
      const panes = [...tile.panes]
      const heights = [...tile.paneHeights]
      const tmpP = panes[paneIdx + 1]
      panes[paneIdx + 1] = panes[paneIdx]
      panes[paneIdx] = tmpP
      const tmpH = heights[paneIdx + 1]
      heights[paneIdx + 1] = heights[paneIdx]
      heights[paneIdx] = tmpH
      return {
        workspaces: s.workspaces.map((w, wi) =>
          wi !== wsIdx ? w : {
            ...w,
            tiles: w.tiles.map((t, ti) =>
              ti !== tileIdx ? t : { ...t, panes, paneHeights: heights, focusedPane: paneIdx + 1 }
            ),
          }
        ),
        focusedPaneUuid: panes[paneIdx + 1].uuid,
      }
    }),

  movePaneLeft: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const w = s.workspaces[wsIdx]
      if (!w) return s
      const tile = w.tiles[tileIdx]
      if (!tile) return s
      const pane = tile.panes[paneIdx]
      if (!pane) return s

      const tiles = w.tiles.map(t => ({ ...t, panes: [...t.panes], paneHeights: [...t.paneHeights] }))
      const tileWidths = [...w.tileWidths]
      const srcTile = tiles[tileIdx]
      let focusedTile: number

      if (srcTile.panes.length > 1) {
        srcTile.panes.splice(paneIdx, 1)
        srcTile.paneHeights = Array(srcTile.panes.length).fill(1)
        if (srcTile.focusedPane >= srcTile.panes.length)
          srcTile.focusedPane = Math.max(0, srcTile.panes.length - 1)
        const newTile: Tile = { uuid: newUuid(), panes: [pane], focusedPane: 0, paneHeights: [1] }
        const insertAt = Math.max(0, tileIdx)
        tiles.splice(insertAt, 0, newTile)
        tileWidths.splice(insertAt, 0, w.tileWidths[tileIdx] ?? 0.5)
        focusedTile = insertAt
      } else {
        if (tileIdx <= 0) return s
        const dstTile = tiles[tileIdx - 1]
        dstTile.panes.push(pane)
        dstTile.paneHeights = Array(dstTile.panes.length).fill(1)
        dstTile.focusedPane = dstTile.panes.length - 1
        tiles.splice(tileIdx, 1)
        tileWidths.splice(tileIdx, 1)
        focusedTile = tileIdx - 1
      }

      return {
        workspaces: s.workspaces.map((w2, wi) =>
          wi !== wsIdx ? w2 : { ...w2, tiles, tileWidths, focusedTile }
        ),
        focusedPaneUuid: pane.uuid,
      }
    }),

  movePaneRight: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const w = s.workspaces[wsIdx]
      if (!w) return s
      const tile = w.tiles[tileIdx]
      if (!tile) return s
      const pane = tile.panes[paneIdx]
      if (!pane) return s

      const tiles = w.tiles.map(t => ({ ...t, panes: [...t.panes], paneHeights: [...t.paneHeights] }))
      const tileWidths = [...w.tileWidths]
      const srcTile = tiles[tileIdx]
      let focusedTile: number

      if (srcTile.panes.length > 1) {
        srcTile.panes.splice(paneIdx, 1)
        srcTile.paneHeights = Array(srcTile.panes.length).fill(1)
        if (srcTile.focusedPane >= srcTile.panes.length)
          srcTile.focusedPane = Math.max(0, srcTile.panes.length - 1)
        const newTile: Tile = { uuid: newUuid(), panes: [pane], focusedPane: 0, paneHeights: [1] }
        const insertAt = Math.min(tileIdx + 1, tiles.length)
        tiles.splice(insertAt, 0, newTile)
        tileWidths.splice(insertAt, 0, w.tileWidths[tileIdx] ?? 0.5)
        focusedTile = insertAt
      } else {
        if (tileIdx >= w.tiles.length - 1) return s
        const dstTile = tiles[tileIdx + 1]
        dstTile.panes.push(pane)
        dstTile.paneHeights = Array(dstTile.panes.length).fill(1)
        dstTile.focusedPane = dstTile.panes.length - 1
        tiles.splice(tileIdx, 1)
        tileWidths.splice(tileIdx, 1)
        focusedTile = tileIdx
      }

      return {
        workspaces: s.workspaces.map((w2, wi) =>
          wi !== wsIdx ? w2 : { ...w2, tiles, tileWidths, focusedTile }
        ),
        focusedPaneUuid: pane.uuid,
      }
    }),

  // ── Overview ──────────────────────────────────────────────────────────────

  toggleOverview: () =>
    set(s => {
      if (s.overviewOpen) {
        return { overviewOpen: false, overviewSelection: null }
      }
      if (s.workspaces.length === 0) return s
      const ws = s.workspaces[s.focusedWs]!
      const tileIdx = ws.focusedTile
      const paneIdx = ws.tiles[tileIdx]?.focusedPane ?? 0
      return {
        overviewOpen: true,
        overviewSelection: { wsIdx: s.focusedWs, tileIdx, paneIdx },
      }
    }),

  openOverview: () =>
    set(s => {
      if (s.overviewOpen || s.workspaces.length === 0) return s
      const ws = s.workspaces[s.focusedWs]!
      const tileIdx = ws.focusedTile
      const paneIdx = ws.tiles[tileIdx]?.focusedPane ?? 0
      return {
        overviewOpen: true,
        overviewSelection: { wsIdx: s.focusedWs, tileIdx, paneIdx },
      }
    }),

  closeOverview: (commit = true) => {
    const { overviewOpen, overviewSelection } = get()
    if (!overviewOpen) return
    if (commit && overviewSelection) {
      const { wsIdx, tileIdx, paneIdx } = overviewSelection
      set(s => {
        if (!s.workspaces[wsIdx]?.tiles[tileIdx]?.panes[paneIdx]) {
          return { overviewOpen: false, overviewSelection: null }
        }
        return {
          focusedWs: wsIdx,
          focusedPaneUuid: s.workspaces[wsIdx]!.tiles[tileIdx]!.panes[paneIdx]!.uuid,
          workspaces: s.workspaces.map((w, wi) =>
            wi !== wsIdx ? w : {
              ...w,
              focusedTile: tileIdx,
              tiles: w.tiles.map((t, ti) =>
                ti !== tileIdx ? t : { ...t, focusedPane: paneIdx },
              ),
            },
          ),
          overviewOpen: false,
          overviewSelection: null,
        }
      })
    } else {
      set({ overviewOpen: false, overviewSelection: null })
    }
  },

  setOverviewSelection: (sel) => set({ overviewSelection: sel }),

  moveOverviewSelection: (axis, dir) =>
    set(s => {
      if (!s.overviewSelection) return s
      const sel = { ...s.overviewSelection }
      const ws = s.workspaces[sel.wsIdx]
      if (!ws) return s

      if (axis === 'ws') {
        const next = sel.wsIdx + dir
        if (next < 0 || next >= s.workspaces.length) return s
        const newWs = s.workspaces[next]!
        sel.wsIdx = next
        sel.tileIdx = Math.min(sel.tileIdx, newWs.tiles.length - 1)
        const tile = newWs.tiles[sel.tileIdx]
        sel.paneIdx = tile ? Math.min(sel.paneIdx, tile.panes.length - 1) : 0
      } else if (axis === 'tile') {
        const next = sel.tileIdx + dir
        if (next < 0 || next >= ws.tiles.length) return s
        sel.tileIdx = next
        sel.paneIdx = 0
      } else {
        const tile = ws.tiles[sel.tileIdx]
        if (!tile) return s
        const next = sel.paneIdx + dir
        if (next < 0 || next >= tile.panes.length) return s
        sel.paneIdx = next
      }
      return { overviewSelection: sel }
    }),

  selectPrevWorkspace: () => {
    const { focusedWs, workspaces } = get()
    if (focusedWs <= 0) return
    set(s => {
      const ws = workspaces[focusedWs - 1]!
      const tile = ws.tiles[ws.focusedTile]!
      return {
        focusedWs: focusedWs - 1,
        focusedPaneUuid: tile.panes[tile.focusedPane]!.uuid,
        workspaces: s.workspaces.map((w, wi) =>
          wi !== focusedWs - 1 ? w : {
            ...w,
            focusedTile: ws.focusedTile,
            tiles: w.tiles.map((t, ti) =>
              ti !== ws.focusedTile ? t : { ...t, focusedPane: ws.tiles[ws.focusedTile]!.focusedPane },
            ),
          },
        ),
      }
    })
  },

  selectNextWorkspace: () => {
    const { focusedWs, workspaces } = get()
    if (focusedWs >= workspaces.length - 1) return
    set(s => {
      const ws = workspaces[focusedWs + 1]!
      const tile = ws.tiles[ws.focusedTile]!
      return {
        focusedWs: focusedWs + 1,
        focusedPaneUuid: tile.panes[tile.focusedPane]!.uuid,
        workspaces: s.workspaces.map((w, wi) =>
          wi !== focusedWs + 1 ? w : {
            ...w,
            focusedTile: ws.focusedTile,
            tiles: w.tiles.map((t, ti) =>
              ti !== ws.focusedTile ? t : { ...t, focusedPane: ws.tiles[ws.focusedTile]!.focusedPane },
            ),
          },
        ),
      }
    })
  },

  selectWorkspaceByIndex: (idx) => {
    const { workspaces } = get()
    if (idx < 0 || idx >= workspaces.length) return
    set(s => {
      const ws = workspaces[idx]!
      const tile = ws.tiles[ws.focusedTile]!
      return {
        focusedWs: idx,
        focusedPaneUuid: tile.panes[tile.focusedPane]!.uuid,
        workspaces: s.workspaces.map((w, wi) =>
          wi !== idx ? w : {
            ...w,
            focusedTile: ws.focusedTile,
            tiles: w.tiles.map((t, ti) =>
              ti !== ws.focusedTile ? t : { ...t, focusedPane: ws.tiles[ws.focusedTile]!.focusedPane },
            ),
          },
        ),
      }
    })
  },

  // ── Server sync ───────────────────────────────────────────────────────────

  refreshFromServer: async () => {
    try {
      const allServers = await serverApi.list()
      if (allServers.length === 0) {
        set({ workspaces: [], focusedWs: 0, focusedPaneUuid: null })
        return
      }

      const workspaces: Workspace[] = []

      for (const srv of allServers) {
        let serverWorkspaces
        try {
          serverWorkspaces = await workspaceApi.list(srv.uuid)
        } catch {
          continue
        }

        for (const serverWs of serverWorkspaces) {
          const serverPanes = await paneApi.list(serverWs.uuid)

          // Group panes by tile_index
          const tileMap = new Map<number, typeof serverPanes>()
          for (const p of serverPanes) {
            const tileIdx = p.tile_index
            if (!tileMap.has(tileIdx)) {
              tileMap.set(tileIdx, [])
            }
            tileMap.get(tileIdx)!.push(p)
          }

          // Sort tiles by tile_index, panes within each tile by pane_index
          const sortedTileIndices = Array.from(tileMap.keys()).sort((a, b) => a - b)
          const tiles: Tile[] = sortedTileIndices.map(tileIdx => {
            const panesInTile = tileMap.get(tileIdx)!
            panesInTile.sort((a, b) => a.pane_index - b.pane_index)
            return {
              uuid: panesInTile[0]?.uuid ?? newUuid(),
              panes: panesInTile.map(p => ({
                uuid: p.uuid,
                kind: p.kind as PaneKind,
                title: p.name,
              })),
              focusedPane: 0,
              paneHeights: panesInTile.map(p => p.height ?? 1),
            }
          })

          // Calculate tile widths from pane widths (use first pane's width per tile)
          const tileWidths = sortedTileIndices.map(tileIdx => {
            const panesInTile = tileMap.get(tileIdx)!
            return panesInTile[0]?.width ?? 0.5
          })

          workspaces.push({
            uuid: serverWs.uuid,
            name: serverWs.name,
            customName: true,
            tiles,
            tileWidths,
            focusedTile: 0,
          })
        }
      }

      // Preserve focused pane if it still exists
      const currentFocused = get().focusedPaneUuid
      let focusedWs = get().focusedWs
      let focusedPaneUuid: string | null = null

      if (workspaces.length > 0) {
        // Check if current focused workspace still exists
        if (focusedWs >= workspaces.length) focusedWs = 0
        const ws = workspaces[focusedWs]
        if (ws) {
          // Check if current focused pane still exists
          const paneExists = ws.tiles.some(t => t.panes.some(p => p.uuid === currentFocused))
          if (paneExists) {
            focusedPaneUuid = currentFocused
          } else {
            focusedPaneUuid = ws.tiles[0]?.panes[0]?.uuid ?? null
          }
        }
      }

      set({ workspaces, focusedWs, focusedPaneUuid })
    } catch (e) {
      console.error('Failed to refresh from server:', e)
    }
  },
}))
