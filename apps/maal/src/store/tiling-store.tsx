import { create } from 'zustand'
import { paneRegistry } from '@maal/pane'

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
  borderRadius: number
  borderSize: number

  // Appearance options
  backgroundTransparency: number
  backdropFilter: boolean
  noiseAmount: number
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  inactiveBorderColor: string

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
  setBorderRadius: (v: number) => void
  setBorderSize: (v: number) => void

  // ── Appearance actions
  setBackgroundTransparency: (v: number) => void
  setBackdropFilter: (v: boolean) => void
  setNoiseAmount: (v: number) => void
  setActivePaneOpacity: (v: number) => void
  setInactivePaneOpacity: (v: number) => void
  setActiveBorderColor: (v: string) => void
  setInactiveBorderColor: (v: string) => void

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

const LAYOUT_KEY = 'maal-layout-settings'

interface LayoutSettings {
  padding: number
  borderRadius: number
  borderSize: number
  backgroundTransparency: number
  backdropFilter: boolean
  noiseAmount: number
  activePaneOpacity: number
  inactivePaneOpacity: number
  activeBorderColor: string
  inactiveBorderColor: string
}

const defaultLayout: LayoutSettings = {
  padding: 2,
  borderRadius: 8,
  borderSize: 1,
  backgroundTransparency: 100,
  backdropFilter: false,
  noiseAmount: 0,
  activePaneOpacity: 100,
  inactivePaneOpacity: 60,
  activeBorderColor: 'hsl(var(--border))',
  inactiveBorderColor: 'hsl(var(--border))',
}

function loadLayout(): LayoutSettings {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (raw) return { ...defaultLayout, ...JSON.parse(raw) }
  } catch {}
  return defaultLayout
}

function saveLayout(settings: Partial<LayoutSettings>) {
  try {
    const current = loadLayout()
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ ...current, ...settings }))
  } catch {}
}

const savedLayout = loadLayout()

const initialWorkspace = makeWorkspace(0)

export const useTilingStore = create<TilingState>((set, get) => ({
  workspaces: [initialWorkspace],
  focusedWs: 0,
  focusedPaneUuid: initialWorkspace.tiles[0].panes[0].uuid,
  padding: savedLayout.padding,
  borderRadius: savedLayout.borderRadius,
  borderSize: savedLayout.borderSize,
  backgroundTransparency: savedLayout.backgroundTransparency,
  backdropFilter: savedLayout.backdropFilter,
  noiseAmount: savedLayout.noiseAmount,
  activePaneOpacity: savedLayout.activePaneOpacity,
  inactivePaneOpacity: savedLayout.inactivePaneOpacity,
  activeBorderColor: savedLayout.activeBorderColor,
  inactiveBorderColor: savedLayout.inactiveBorderColor,
  dragState: null,
  dragTarget: null,
  paneResizeDrag: null,
  tileResizeDrag: null,
  overviewOpen: false,
  overviewSelection: null,

  // ── Workspace ─────────────────────────────────────────────────────────────

  newWorkspace: () =>
    set(s => {
      const ws = makeWorkspace(s.workspaces.length)
      return {
        workspaces: [...s.workspaces, ws],
        focusedWs: s.workspaces.length,
        focusedPaneUuid: ws.tiles[0].panes[0].uuid,
      }
    }),

  closeWorkspace: (wsIdx) =>
    set(s => {
      if (s.workspaces.length === 0) return s
      const workspaces = s.workspaces.filter((_, i) => i !== wsIdx)
      if (workspaces.length === 0) {
        return { workspaces, focusedWs: 0, focusedPaneUuid: null }
      }
      const focusedWs = Math.min(s.focusedWs >= workspaces.length ? workspaces.length - 1 : s.focusedWs, workspaces.length - 1)
      const ws = workspaces[focusedWs]!
      const tile = ws.tiles[ws.focusedTile]!
      return { workspaces, focusedWs, focusedPaneUuid: tile.panes[tile.focusedPane]!.uuid }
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
      const tile = ws.tiles[ws.focusedTile]!
      return { focusedWs: wsIdx, focusedPaneUuid: tile.panes[tile.focusedPane]!.uuid }
    }),

  // ── Tile ──────────────────────────────────────────────────────────────────

  newTile: (kind = 'terminal') =>
    set(s => {
      if (s.workspaces.length === 0) {
        const ws = makeWorkspace(0)
        return {
          workspaces: [ws],
          focusedWs: 0,
          focusedPaneUuid: ws.tiles[0]!.panes[0]!.uuid,
        }
      }
      const tile = makeTile(kind)
      const workspaces = s.workspaces.map((w, i) => {
        if (i !== s.focusedWs) return w
        const count = w.tiles.length
        const tileWidths = count === 1 ? [0.5, 0.5] : [...w.tileWidths, 0.5]
        return { ...w, tiles: [...w.tiles, tile], tileWidths, focusedTile: count }
      })
      return { workspaces, focusedPaneUuid: tile.panes[0]!.uuid }
    }),

  closeTile: (wsIdx, tileIdx) =>
    set(s => {
      const w = s.workspaces[wsIdx]
      if (!w) return s
      let focusedPaneUuid: string | null = null
      const next = s.workspaces.filter((_, wi) => wi !== wsIdx)
      if (w.tiles.length <= 1) {
        if (next.length === 0) {
          return { workspaces: [], focusedWs: 0, focusedPaneUuid: null }
        }
        const focusedWs = Math.min(s.focusedWs >= next.length ? next.length - 1 : s.focusedWs, next.length - 1)
        const newWs = next[focusedWs]!
        const tile = newWs.tiles[newWs.focusedTile]!
        focusedPaneUuid = tile.panes[tile.focusedPane]!.uuid
        return { workspaces: next, focusedWs, focusedPaneUuid }
      }
      const workspaces = s.workspaces.map((w2, wi) => {
        if (wi !== wsIdx) return w2
        const tiles = w2.tiles.filter((_, ti) => ti !== tileIdx)
        const tileWidths = w2.tileWidths.filter((_, ti) => ti !== tileIdx)
        const focusedTile = Math.min(w2.focusedTile, tiles.length - 1)
        const pi = tiles[focusedTile]?.focusedPane ?? 0
        focusedPaneUuid = tiles[focusedTile]?.panes[pi]?.uuid ?? null
        return { ...w2, tiles, tileWidths, focusedTile }
      })
      return { workspaces, focusedPaneUuid }
    }),

  // ── Pane ──────────────────────────────────────────────────────────────────

  splitDown: (wsIdx, tileIdx, kind?: PaneKind) =>
    set(s => {
      let focusedPaneUuid: string | null = s.focusedPaneUuid
      const workspaces = s.workspaces.map((w, wi) => {
        if (wi !== wsIdx) return w
        return {
          ...w,
          tiles: w.tiles.map((t, ti) => {
            if (ti !== tileIdx) return t
            const effectiveKind = kind ?? t.panes[t.focusedPane]?.kind ?? 'terminal'
            const pane = makePane(effectiveKind)
            const insertAt = t.focusedPane + 1
            const panes = [...t.panes]
            panes.splice(insertAt, 0, pane)
            const paneHeights = Array(panes.length).fill(1)
            focusedPaneUuid = pane.uuid
            return { ...t, panes, paneHeights, focusedPane: insertAt }
          }),
        }
      })
      return { workspaces, focusedPaneUuid }
    }),

  closePane: (wsIdx, tileIdx, paneIdx) =>
    set(s => {
      const w = s.workspaces[wsIdx]
      const tile = w?.tiles[tileIdx]
      if (!w || !tile) return s

      // Last pane of the only tile of the only (or focused) workspace → close workspace
      if (tile.panes.length <= 1 && w.tiles.length <= 1) {
        const next = s.workspaces.filter((_, wi) => wi !== wsIdx)
        if (next.length === 0) {
          return { workspaces: [], focusedWs: 0, focusedPaneUuid: null }
        }
        const focusedWs = Math.min(s.focusedWs >= next.length ? next.length - 1 : s.focusedWs, next.length - 1)
        const newWs = next[focusedWs]!
        const newTile = newWs.tiles[newWs.focusedTile]!
        return {
          workspaces: next,
          focusedWs,
          focusedPaneUuid: newTile.panes[newTile.focusedPane]!.uuid,
        }
      }

      let focusedPaneUuid: string | null = null
      const workspaces = s.workspaces.map((w2, wi) => {
        if (wi !== wsIdx) return w2
        if (tile.panes.length <= 1) {
          const tiles = w2.tiles.filter((_, ti) => ti !== tileIdx)
          const tileWidths = w2.tileWidths.filter((_, ti) => ti !== tileIdx)
          const focusedTile = Math.min(w2.focusedTile, tiles.length - 1)
          const pi = tiles[focusedTile]?.focusedPane ?? 0
          focusedPaneUuid = tiles[focusedTile]?.panes[pi]?.uuid ?? null
          return { ...w2, tiles, tileWidths, focusedTile }
        }
        const panes = tile.panes.filter((_, pi) => pi !== paneIdx)
        const paneHeights = [...tile.paneHeights]
        const removed = paneHeights.splice(paneIdx, 1)[0]
        const neighbor = paneIdx > 0 ? paneIdx - 1 : 0
        if (paneHeights[neighbor] !== undefined) paneHeights[neighbor] += removed
        const focusedPane = Math.min(tile.focusedPane, panes.length - 1)
        focusedPaneUuid = panes[focusedPane]?.uuid ?? null
        return {
          ...w2,
          tiles: w2.tiles.map((t, ti) =>
            ti !== tileIdx ? t : { ...t, panes, paneHeights, focusedPane },
          ),
        }
      })
      return { workspaces, focusedPaneUuid }
    }),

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

  setPadding: (v) => { saveLayout({ padding: v }); set({ padding: v }) },
  setBorderRadius: (v) => {
    document.documentElement.style.setProperty('--radius', `${v}px`)
    saveLayout({ borderRadius: v })
    set({ borderRadius: v })
  },
  setBorderSize: (v) => { saveLayout({ borderSize: v }); set({ borderSize: v }) },

  setBackgroundTransparency: (v) => { saveLayout({ backgroundTransparency: v }); set({ backgroundTransparency: v }) },
  setBackdropFilter: (v) => { saveLayout({ backdropFilter: v }); set({ backdropFilter: v }) },
  setNoiseAmount: (v) => { saveLayout({ noiseAmount: v }); set({ noiseAmount: v }) },
  setActivePaneOpacity: (v) => { saveLayout({ activePaneOpacity: v }); set({ activePaneOpacity: v }) },
  setInactivePaneOpacity: (v) => { saveLayout({ inactivePaneOpacity: v }); set({ inactivePaneOpacity: v }) },
  setActiveBorderColor: (v) => { saveLayout({ activeBorderColor: v }); set({ activeBorderColor: v }) },
  setInactiveBorderColor: (v) => { saveLayout({ inactiveBorderColor: v }); set({ inactiveBorderColor: v }) },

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
}))
