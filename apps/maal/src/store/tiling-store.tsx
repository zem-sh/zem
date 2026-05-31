import { create } from 'zustand'

// ─── Types ────────────────────────────────────────────────────────────────────

export type PaneKind = 'terminal' | 'explorer' | 'rest-client' | 'db' | 'ssh'

export interface Pane {
  id: number
  title: string
  kind: PaneKind
}

export interface Tile {
  id: number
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

// ─── ID counter ───────────────────────────────────────────────────────────────

let _nextId = 1
const newId = () => _nextId++

// ─── Factory helpers ──────────────────────────────────────────────────────────

const paneTitleForKind = (kind: PaneKind): string => {
  switch (kind) {
    case 'terminal': return 'Terminal'
    case 'explorer': return 'Explorer'
    case 'rest-client': return 'REST'
    case 'db': return 'Database'
    case 'ssh': return 'SSH'
    default: return 'Pane'
  }
}

export const makePane = (kind: PaneKind = 'terminal', title?: string): Pane => ({
  id: newId(),
  title: title ?? paneTitleForKind(kind),
  kind,
})

export const makeTile = (kind: PaneKind = 'terminal'): Tile => {
  const pane = makePane(kind)
  return { id: newId(), panes: [pane], focusedPane: 0, paneHeights: [1] }
}

export const makeWorkspace = (idx: number): Workspace => {
  const tile = makeTile()
  return {
    id: newId(),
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
  focusedPaneId: number | null

  // Layout options
  padding: number
  borderRadius: number

  // Appearance options
  backgroundTransparency: number
  backdropFilter: boolean
  noiseAmount: number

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
  focusPaneById: (paneId: number) => void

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
  setBorderRadius: (v: number) => void

  // ── Appearance actions
  setBackgroundTransparency: (v: number) => void
  setBackdropFilter: (v: boolean) => void
  setNoiseAmount: (v: number) => void

  // ── Drag & drop
  setDragState: (drag: DragState | null) => void
  setDragTarget: (target: PaneDragTarget | null) => void
  dropPane: () => void
}

// ─── Store ────────────────────────────────────────────────────────────────────

const initialWorkspace = makeWorkspace(0)

export const useTilingStore = create<TilingState>((set, get) => ({
  workspaces: [initialWorkspace],
  focusedWs: 0,
  focusedPaneId: initialWorkspace.tiles[0].panes[0].id,
  padding: 2,
  borderRadius: 8,
  backgroundTransparency: 100,
  backdropFilter: false,
  noiseAmount: 0,
  dragState: null,
  dragTarget: null,
  paneResizeDrag: null,
  tileResizeDrag: null,

  // ── Workspace ─────────────────────────────────────────────────────────────

  newWorkspace: () =>
    set(s => {
      const ws = makeWorkspace(s.workspaces.length)
      return {
        workspaces: [...s.workspaces, ws],
        focusedWs: s.workspaces.length,
        focusedPaneId: ws.tiles[0].panes[0].id,
      }
    }),

  closeWorkspace: (wsIdx) =>
    set(s => {
      if (s.workspaces.length <= 1) return s
      const workspaces = s.workspaces.filter((_, i) => i !== wsIdx)
      const focusedWs = Math.min(s.focusedWs, workspaces.length - 1)
      const ws = workspaces[focusedWs]
      const tile = ws.tiles[ws.focusedTile]
      return { workspaces, focusedWs, focusedPaneId: tile.panes[tile.focusedPane].id }
    }),

  renameWorkspace: (wsIdx, name) =>
    set(s => ({
      workspaces: s.workspaces.map((w, i) =>
        i === wsIdx ? { ...w, name, customName: true } : w,
      ),
    })),

  selectWorkspace: (wsIdx) =>
    set(s => {
      const ws = s.workspaces[wsIdx]
      if (!ws) return s
      const tile = ws.tiles[ws.focusedTile]
      return { focusedWs: wsIdx, focusedPaneId: tile.panes[tile.focusedPane].id }
    }),

  // ── Tile ──────────────────────────────────────────────────────────────────

  newTile: (kind = 'terminal') =>
    set(s => {
      const tile = makeTile(kind)
      const workspaces = s.workspaces.map((w, i) => {
        if (i !== s.focusedWs) return w
        const count = w.tiles.length
        const tileWidths = count === 1 ? [0.5, 0.5] : [...w.tileWidths, 0.5]
        return { ...w, tiles: [...w.tiles, tile], tileWidths, focusedTile: count }
      })
      return { workspaces, focusedPaneId: tile.panes[0].id }
    }),

  closeTile: (wsIdx, tileIdx) =>
    set(s => {
      let focusedPaneId: number | null = null
      const workspaces = s.workspaces.map((w, wi) => {
        if (wi !== wsIdx || w.tiles.length <= 1) return w
        const tiles = w.tiles.filter((_, ti) => ti !== tileIdx)
        const tileWidths = w.tileWidths.filter((_, ti) => ti !== tileIdx)
        const focusedTile = Math.min(w.focusedTile, tiles.length - 1)
        const pi = tiles[focusedTile]?.focusedPane ?? 0
        focusedPaneId = tiles[focusedTile]?.panes[pi]?.id ?? null
        return { ...w, tiles, tileWidths, focusedTile }
      })
      return { workspaces, focusedPaneId }
    }),

  // ── Pane ──────────────────────────────────────────────────────────────────

  splitDown: (wsIdx, tileIdx, kind?: PaneKind) =>
    set(s => {
      let focusedPaneId: number | null = s.focusedPaneId
      const workspaces = s.workspaces.map((w, wi) => {
        if (wi !== wsIdx) return w
        return {
          ...w,
          tiles: w.tiles.map((t, ti) => {
            if (ti !== tileIdx || t.panes.length >= 4) return t
            const effectiveKind = kind ?? t.panes[t.focusedPane]?.kind ?? 'terminal'
            const pane = makePane(effectiveKind)
            const insertAt = t.focusedPane + 1
            const panes = [...t.panes]
            panes.splice(insertAt, 0, pane)
            const paneHeights = Array(panes.length).fill(1)
            focusedPaneId = pane.id
            return { ...t, panes, paneHeights, focusedPane: insertAt }
          }),
        }
      })
      return { workspaces, focusedPaneId }
    }),

  closePane: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      let focusedPaneId: number | null = null
      const workspaces = s.workspaces.map((w, wi) => {
        if (wi !== wsIdx) return w
        const tile = w.tiles[tileIdx]
        if (tile.panes.length <= 1) {
          if (w.tiles.length <= 1) return w
          const tiles = w.tiles.filter((_, ti) => ti !== tileIdx)
          const tileWidths = w.tileWidths.filter((_, ti) => ti !== tileIdx)
          const focusedTile = Math.min(w.focusedTile, tiles.length - 1)
          const pi = tiles[focusedTile]?.focusedPane ?? 0
          focusedPaneId = tiles[focusedTile]?.panes[pi]?.id ?? null
          return { ...w, tiles, tileWidths, focusedTile }
        }
        const panes = tile.panes.filter((_, pi) => pi !== paneIdx)
        const paneHeights = [...tile.paneHeights]
        const removed = paneHeights.splice(paneIdx, 1)[0]
        const neighbor = paneIdx > 0 ? paneIdx - 1 : 0
        if (paneHeights[neighbor] !== undefined) paneHeights[neighbor] += removed
        const focusedPane = Math.min(tile.focusedPane, panes.length - 1)
        focusedPaneId = panes[focusedPane]?.id ?? null
        return {
          ...w,
          tiles: w.tiles.map((t, ti) =>
            ti !== tileIdx ? t : { ...t, panes, paneHeights, focusedPane },
          ),
        }
      })
      return { workspaces, focusedPaneId }
    }),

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

  // ── Resize ────────────────────────────────────────────────────────────────

  setPaneResizeDrag: (drag) => set({ paneResizeDrag: drag }),
  setTileResizeDrag: (drag) => set({ tileResizeDrag: drag }),

  applyPaneResize: (wsIdx, tileIdx, paneIdx, a, b) =>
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
    })),

  applyTileResize: (wsIdx, tileIdx, width) =>
    set(s => ({
      workspaces: s.workspaces.map((w, wi) => {
        if (wi !== wsIdx) return w
        const tileWidths = [...w.tileWidths]
        tileWidths[tileIdx] = width
        return { ...w, tileWidths }
      }),
    })),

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

  setPadding: (v) => set({ padding: v }),
  setBorderRadius: (v) => {
    document.documentElement.style.setProperty('--radius', `${v}px`)
    set({ borderRadius: v })
  },

  setBackgroundTransparency: (v) => set({ backgroundTransparency: v }),
  setBackdropFilter: (v) => set({ backdropFilter: v }),
  setNoiseAmount: (v) => set({ noiseAmount: v }),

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
      const newTileObj: Tile = { id: newId(), panes: [movedPane], focusedPane: 0, paneHeights: [1] }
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
        const newTile: Tile = { id: newId(), panes: [pane], focusedPane: 0, paneHeights: [1] }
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
        const newTile: Tile = { id: newId(), panes: [pane], focusedPane: 0, paneHeights: [1] }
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
}))
