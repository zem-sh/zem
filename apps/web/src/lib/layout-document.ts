import type { FloatRect, LayoutSnapshot, PaneLayoutState, PaneMeta } from '@/lib/api/types'
import type { Column, ColumnDisplay, Pane, PinEdge } from '@/store/layout-types'

export interface TilingSlot {
  id: number
  height: number
}

export interface TilingColumnDoc {
  id: number
  width: number
  panes: TilingSlot[]
  display?: ColumnDisplay
  pin?: PinEdge | null
  maximized?: boolean
  restore_width?: number | null
  active_pane_id?: number | null
}

function parseDisplay(value: unknown): ColumnDisplay {
  return value === 'tabbed' ? 'tabbed' : 'normal'
}

function parsePin(value: unknown): PinEdge | null {
  return value === 'left' || value === 'right' ? value : null
}

/** True when two store columns describe the same strip slot. */
export function sameColumn(a: Column, b: Column): boolean {
  return (
    a.id === b.id &&
    a.width === b.width &&
    (a.display ?? 'normal') === (b.display ?? 'normal') &&
    (a.pin ?? null) === (b.pin ?? null) &&
    !!a.maximized === !!b.maximized &&
    (a.restoreWidth ?? null) === (b.restoreWidth ?? null) &&
    (a.activePaneId ?? null) === (b.activePaneId ?? null)
  )
}

export interface TilingDocument {
  columns: TilingColumnDoc[]
  detached: Record<string, { float?: FloatRect | null; dock?: PaneLayoutState['dock'] }>
  next_column_id?: number
}

export interface FloatingWindow {
  id: number
  x: number
  y: number
  w: number
  h: number
  z: number
}

export interface FloatingDocument {
  windows: FloatingWindow[]
  next_z?: number
}

export interface LayoutView {
  columns: Column[]
  panes: Pane[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function parseTilingDocument(document: unknown): TilingDocument {
  const obj = asRecord(document)
  const columns = Array.isArray(obj?.columns) ? (obj!.columns as TilingColumnDoc[]) : []
  const detached = asRecord(obj?.detached) ?? {}
  return {
    columns: columns.map(col => ({
      id: Number(col.id),
      width: Number(col.width ?? 0.5),
      panes: Array.isArray(col.panes)
        ? col.panes.map(slot => ({ id: Number(slot.id), height: Number(slot.height ?? 1) }))
        : [],
      display: parseDisplay(col.display),
      pin: parsePin(col.pin),
      maximized: col.maximized === true,
      restore_width: typeof col.restore_width === 'number' ? col.restore_width : null,
      active_pane_id: typeof col.active_pane_id === 'number' ? col.active_pane_id : null,
    })),
    detached: detached as TilingDocument['detached'],
    next_column_id: typeof obj?.next_column_id === 'number' ? obj.next_column_id : undefined,
  }
}

export function parseFloatingDocument(document: unknown): FloatingDocument {
  const obj = asRecord(document)
  const windows = Array.isArray(obj?.windows) ? (obj!.windows as FloatingWindow[]) : []
  return {
    windows: windows.map(w => ({
      id: Number(w.id),
      x: Number(w.x ?? 0.08),
      y: Number(w.y ?? 0.08),
      w: Number(w.w ?? 0.46),
      h: Number(w.h ?? 0.52),
      z: Number(w.z ?? 1),
    })),
    next_z: typeof obj?.next_z === 'number' ? obj.next_z : undefined,
  }
}

function paneFromMeta(p: PaneMeta, extra: Partial<Pane> = {}): Pane {
  return {
    id: p.id,
    tabId: p.tab_id,
    title: p.resolved_name ?? p.name ?? '',
    kind: p.kind,
    icon: p.resolved_icon ?? p.icon ?? null,
    cwd: p.cwd ?? undefined,
    extra: p.extra && typeof p.extra === 'object' ? (p.extra as Record<string, unknown>) : undefined,
    columnId: extra.columnId ?? 0,
    rowIndex: extra.rowIndex ?? 0,
    height: extra.height ?? 1,
    status: p.status,
    layoutState: extra.layoutState ?? p.layout_state,
  }
}

function hostFlags(p: PaneMeta): PaneLayoutState {
  return {
    minimized: !!p.layout_state?.minimized,
  }
}

/** Map a layout snapshot onto the tiling view the current grid UI reads. */
export function viewFromSnapshot(snap: LayoutSnapshot): LayoutView {
  const byId = new Map(snap.panes.map(p => [p.id, p]))
  if (snap.layout_type === 'floating') {
    const doc = parseFloatingDocument(snap.document)
    const panes = snap.panes.map(meta => {
      const win = doc.windows.find(w => w.id === meta.id)
      const flags = hostFlags(meta)
      return paneFromMeta(meta, {
        columnId: 0,
        rowIndex: 0,
        height: 1,
        layoutState: {
          ...flags,
          float: win
            ? { x: win.x, y: win.y, w: win.w, h: win.h, z: win.z }
            : { x: 0.08, y: 0.08, w: 0.46, h: 0.52, z: 1 },
        },
      })
    })
    return { columns: [], panes }
  }

  if (snap.layout_type === 'tiling' || !snap.layout_type.includes(':')) {
    const doc = parseTilingDocument(snap.document)
    const placed = new Set<number>()
    const panes: Pane[] = []
    const columns: Column[] = doc.columns.map(col => ({
      id: col.id,
      width: col.width,
      display: col.display,
      pin: col.pin,
      maximized: col.maximized,
      restoreWidth: col.restore_width,
      activePaneId: col.active_pane_id,
    }))
    for (const col of doc.columns) {
      col.panes.forEach((slot, row) => {
        const meta = byId.get(slot.id)
        if (!meta) return
        placed.add(slot.id)
        panes.push(paneFromMeta(meta, {
          columnId: col.id,
          rowIndex: row,
          height: slot.height,
          layoutState: hostFlags(meta),
        }))
      })
    }
    for (const meta of snap.panes) {
      if (placed.has(meta.id)) continue
      const detached = doc.detached[String(meta.id)]
      panes.push(paneFromMeta(meta, {
        columnId: 0,
        rowIndex: 0,
        height: 1,
        layoutState: {
          ...hostFlags(meta),
          float: detached?.float ?? null,
          dock: detached?.dock ?? null,
        },
      }))
    }
    return { columns, panes }
  }

  return {
    columns: [],
    panes: snap.panes.map(meta => paneFromMeta(meta, { layoutState: hostFlags(meta) })),
  }
}
