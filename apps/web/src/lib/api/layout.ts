import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { LayoutSnapshot } from './types'

/**
 * Server-authoritative layout API (crates/zem `api/layout.rs`).
 *
 * Every mutation is atomic on the server (one transaction) and returns the
 * tab's new `LayoutSnapshot`, which callers apply directly — no refetch.
 */
export const layoutApi = {
  get: async (tabId: number): Promise<LayoutSnapshot> => {
    const res = await apiFetch<{ data: LayoutSnapshot }>(`/api/layout/${tabId}`)
    return res.data
  },

  /** Create a new pane in a fresh column; with `afterPaneId` the column is
   *  inserted to the right of that pane's column instead of the tab's right. */
  createPane: async (tabId: number, body: { kind: string; name?: string; width?: number; extra?: string; afterPaneId?: number }): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane`, body)
    return res.data
  },

  /** Append a new pane below the given pane's column. */
  splitPane: async (tabId: number, paneId: number, body: { kind: string; name?: string; extra?: string }): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}/split`, body)
    return res.data
  },

  /** Close a pane, collapsing its column when empty. */
  closePane: async (tabId: number, paneId: number): Promise<LayoutSnapshot> => {
    const res = await apiDelete<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}`)
    return res.data
  },

  /** Move a pane one step in a direction. */
  movePane: async (tabId: number, paneId: number, direction: 'left' | 'right' | 'up' | 'down'): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}/move/${direction}`, {})
    return res.data
  },

  /** Move a pane to another tab in the same session. */
  movePaneToTab: async (paneId: number, tabId: number): Promise<{ pane_id: number; source_tab_id: number; target_tab_id: number }> => {
    const res = await apiPost<{ data: { pane_id: number; source_tab_id: number; target_tab_id: number } }>(
      `/api/layout/pane/${paneId}/move-to-tab/${tabId}`,
      {},
    )
    return res.data
  },

  /** Resize a pane (height), shifting the delta onto its neighbor. */
  resizePane: async (tabId: number, paneId: number, height: number): Promise<LayoutSnapshot> => {
    const res = await apiPut<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}`, { height })
    return res.data
  },

  /** Resize a column (width). */
  resizeColumn: async (tabId: number, columnId: number, width: number): Promise<LayoutSnapshot> => {
    const res = await apiPut<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/column/${columnId}`, { width })
    return res.data
  },

  /** Drag-and-drop a pane onto a row edge of a column. */
  drop: async (tabId: number, body: { pane_id: number; column_id: number; row: number; zone: string }): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/drop`, body)
    return res.data
  },

  /** Focus a pane (persists so remote clients follow). */
  focus: async (tabId: number, paneId: number): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/focus`, { pane_id: paneId })
    return res.data
  },

  /** Change a pane's engine-owned state: minimize, float, dock, move/resize. */
  setPaneState: async (
    tabId: number,
    paneId: number,
    body: { minimized?: boolean; floating?: boolean; rect?: { x: number; y: number; w: number; h: number } },
  ): Promise<LayoutSnapshot> => {
    const res = await apiPut<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}/state`, body)
    return res.data
  },

  /** Bring a floating pane to the front (no-op for tiled panes). */
  raisePane: async (tabId: number, paneId: number): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}/raise`, {})
    return res.data
  },
}
