import { create } from 'zustand'
import { updateConfig } from '@/lib/config'
import { paneApi } from '@/lib/api'
import { invalidateQueries } from '@/lib/queries'

// ─── Types ────────────────────────────────────────────────────────────────────

export type PaneKind = string

export interface Pane {
  id: number
  title: string
  kind: PaneKind
  cwd?: string
}

export interface Tile {
  id: string
  panes: Pane[]
  focusedPane: number
  paneHeights: number[]
}

export interface Workspace {
  id: number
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

// ─── Local tile ID ─────────────────────────────────────────────────────────────

const TILE_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const TILE_ID_LEN = 8

export const newTileId = (): string => {
  const buf = new Uint8Array(TILE_ID_LEN)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf)
  } else {
    for (let i = 0; i < TILE_ID_LEN; i++) buf[i] = Math.floor(Math.random() * 256)
  }
  let out = ''
  for (let i = 0; i < TILE_ID_LEN; i++) out += TILE_ID_ALPHABET[buf[i]! % TILE_ID_ALPHABET.length]
  return out
}

// ─── Factory helpers ──────────────────────────────────────────────────────────

export const makePane = (kind: PaneKind = 'terminal', title?: string): Pane => ({
  id: 0, // assigned by server
  title: title ?? "",
  kind,
})

// ─── Store interface ──────────────────────────────────────────────────────────

interface TilingState {
  workspaces: Workspace[]
  focusedWs: number
  focusedPaneId: number | null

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
  selectWorkspace: (wsIdx: number) => void

  // ── Pane actions
  focusPane: (wsIdx: number, tileIdx: number, paneIdx: number) => void
  focusPaneById: (paneId: number) => void
  focusNewPane: (workspaceId: number, tileIndex: number, paneIndex: number, paneId: number) => void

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

  // ── Drag reorder actions
  reorderWorkspaces: (fromIndex: number, toIndex: number) => void
  reorderPanes: (wsIdx: number, tileIdx: number, fromIndex: number, toIndex: number) => void
  reorderTilesByIds: (wsIdx: number, newOrder: string[]) => void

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
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useTilingStore = create<TilingState>((set, get) => ({
  workspaces: [],
  focusedWs: 0,
  focusedPaneId: null,
  padding: 3,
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

  selectWorkspace: (wsIdx) =>
    set(s => {
      const ws = s.workspaces[wsIdx]
      if (!ws) return s
      const tile = ws.tiles[ws.focusedTile]
      const pane = tile?.panes[tile.focusedPane]
      return { focusedWs: wsIdx, focusedPaneId: pane?.id ?? null }
    }),

  // ── Pane ──────────────────────────────────────────────────────────────────

  focusPane: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const pane = s.workspaces[wsIdx]?.tiles[tileIdx]?.panes[paneIdx]
      if (!pane) return s
      return {
        focusedWs: wsIdx,
        focusedPaneId: pane.id,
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

  focusPaneById: (paneId) =>
    set(s => {
      if (s.focusedPaneId === paneId) return s
      for (let wi = 0; wi < s.workspaces.length; wi++) {
        const w = s.workspaces[wi]
        if (!w) continue
        for (let ti = 0; ti < w.tiles.length; ti++) {
          const t = w.tiles[ti]
          if (!t) continue
          for (let pi = 0; pi < t.panes.length; pi++) {
            if (t.panes[pi].id === paneId) {
              return {
                focusedWs: wi,
                focusedPaneId: paneId,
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

  focusNewPane: (workspaceId, tileIndex, paneIndex, paneId) =>
    set(s => {
      const wsIdx = s.workspaces.findIndex(w => w.id === workspaceId)
      if (wsIdx === -1) return { focusedPaneId: paneId }
      const ws = s.workspaces[wsIdx]!
      const tile = ws.tiles[tileIndex]
      return {
        focusedWs: wsIdx,
        focusedPaneId: paneId,
        workspaces: s.workspaces.map((w, wi) =>
          wi !== wsIdx ? w : {
            ...w,
            focusedTile: tileIndex,
            tiles: tile
              ? w.tiles.map((t, ti) =>
                ti !== tileIndex ? t : { ...t, focusedPane: paneIndex }
              )
              : w.tiles,
          }
        ),
      }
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
    const s = get()
    const ws = s.workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    const pane = tile?.panes[paneIdx]
    const adjPane = tile?.panes[paneIdx + 1]
    if (pane) paneApi.update(pane.id, { height: a }).then(() => invalidateQueries({ queryKey: ['panes'] })).catch(() => { })
    if (adjPane) paneApi.update(adjPane.id, { height: b }).then(() => invalidateQueries({ queryKey: ['panes'] })).catch(() => { })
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
    const s = get()
    const ws = s.workspaces[wsIdx]
    const tile = ws?.tiles[tileIdx]
    const firstPane = tile?.panes[0]
    if (firstPane) paneApi.update(firstPane.id, { width }).then(() => invalidateQueries({ queryKey: ['panes'] })).catch(() => { })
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
      const newTileObj: Tile = { id: newTileId(), panes: [movedPane], focusedPane: 0, paneHeights: [1] }
      const srcWidth = next[tWs].tileWidths[adjTTile] ?? 0.5
      const insertAt = zone === 'left' ? adjTTile : adjTTile + 1
      next[tWs].tiles.splice(insertAt, 0, newTileObj)
      next[tWs].tileWidths.splice(insertAt, 0, srcWidth)
      next[tWs].focusedTile = insertAt
    }

    set({ workspaces: next, focusedPaneId: movedPane.id, dragState: null, dragTarget: null })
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
        focusedPaneId: panes[paneIdx - 1].id,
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
        focusedPaneId: panes[paneIdx + 1].id,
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
        const newTile: Tile = { id: newTileId(), panes: [pane], focusedPane: 0, paneHeights: [1] }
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
        focusedPaneId: pane.id,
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
        const newTile: Tile = { id: newTileId(), panes: [pane], focusedPane: 0, paneHeights: [1] }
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
        focusedPaneId: pane.id,
      }
    }),

  // ── Drag reorder ──────────────────────────────────────────────────────────

  reorderWorkspaces: (fromIndex, toIndex) =>
    set(s => {
      const workspaces = [...s.workspaces]
      const [moved] = workspaces.splice(fromIndex, 1)
      workspaces.splice(toIndex, 0, moved)
      const focusedWs = s.focusedWs === fromIndex
        ? toIndex
        : s.focusedWs > fromIndex && s.focusedWs <= toIndex
          ? s.focusedWs - 1
          : s.focusedWs < fromIndex && s.focusedWs >= toIndex
            ? s.focusedWs + 1
            : s.focusedWs
      return { workspaces, focusedWs }
    }),

  reorderPanes: (wsIdx, tileIdx, fromIndex, toIndex) =>
    set(s => {
      const ws = s.workspaces[wsIdx]
      if (!ws) return s
      const tile = ws.tiles[tileIdx]
      if (!tile) return s

      const panes = [...tile.panes]
      const paneHeights = [...tile.paneHeights]
      const [moved] = panes.splice(fromIndex, 1)
      const movedHeight = paneHeights.splice(fromIndex, 1)[0] ?? 1
      panes.splice(toIndex, 0, moved)
      paneHeights.splice(toIndex, 0, movedHeight)

      const focusedPane = s.focusedPaneId === moved.id ? toIndex : tile.focusedPane

      return {
        workspaces: s.workspaces.map((w, wi) =>
          wi !== wsIdx ? w : {
            ...w,
            tiles: w.tiles.map((t, ti) =>
              ti !== tileIdx ? t : { ...t, panes, paneHeights, focusedPane }
            ),
          }
        ),
      }
    }),

  reorderTilesByIds: (wsIdx, newOrder) =>
    set(s => {
      const ws = s.workspaces[wsIdx]
      if (!ws || newOrder.length !== ws.tiles.length) return s
      const oldOrder = ws.tiles.map(t => t.id)
      const tiles = newOrder.map(id => ws.tiles.find(t => t.id === id)!)
      const tileWidths = newOrder.map(id => {
        const idx = oldOrder.indexOf(id)
        return ws.tileWidths[idx] ?? 1 / newOrder.length
      })
      const oldFocusedTileId = ws.tiles[ws.focusedTile]?.id
      const focusedTile = Math.max(0, newOrder.indexOf(oldFocusedTileId ?? newOrder[0]!))
      return {
        workspaces: s.workspaces.map((w, wi) =>
          wi !== wsIdx ? w : { ...w, tiles, tileWidths, focusedTile }
        ),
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
          focusedPaneId: s.workspaces[wsIdx]!.tiles[tileIdx]!.panes[paneIdx]!.id,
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
        focusedPaneId: tile.panes[tile.focusedPane]!.id,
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
        focusedPaneId: tile.panes[tile.focusedPane]!.id,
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
        focusedPaneId: tile.panes[tile.focusedPane]!.id,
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

  // ─── Server sync ───────────────────────────────────────────────────────────

}))
