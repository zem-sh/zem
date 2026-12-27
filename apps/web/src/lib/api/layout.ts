import { apiFetch, apiPost, apiPut, apiDelete } from '../api-client'
import type { LayoutFocusUpdate, LayoutSnapshot } from './types'

export interface LayoutEngineInfo {
  id: string
  name: string
  builtin: boolean
}

/**
 * Server-authoritative layout API. Host mutations and engine commands both
 * return the tab's new `LayoutSnapshot`.
 */
export const layoutApi = {
  engines: async (): Promise<LayoutEngineInfo[]> => {
    const res = await apiFetch<{ data: LayoutEngineInfo[] }>('/api/layout/engines')
    return res.data
  },

  get: async (tabId: number): Promise<LayoutSnapshot> => {
    const res = await apiFetch<{ data: LayoutSnapshot }>(`/api/layout/${tabId}`)
    return res.data
  },

  createPane: async (
    tabId: number,
    body: {
      kind: string
      name?: string
      width?: number
      extra?: string
      afterPaneId?: number
      splitFrom?: number
      hint?: Record<string, unknown>
    },
  ): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane`, {
      kind: body.kind,
      name: body.name,
      width: body.width,
      extra: body.extra,
      after_pane_id: body.afterPaneId,
      split_from: body.splitFrom,
      hint: body.hint,
    })
    return res.data
  },

  splitPane: async (
    tabId: number,
    paneId: number,
    body: { kind: string; name?: string; extra?: string },
  ): Promise<LayoutSnapshot> => {
    return layoutApi.createPane(tabId, { ...body, splitFrom: paneId })
  },

  closePane: async (tabId: number, paneId: number): Promise<LayoutSnapshot> => {
    const res = await apiDelete<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}`)
    return res.data
  },

  closePanes: async (tabId: number, paneIds: number[]): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/panes/close`, {
      pane_ids: paneIds,
    })
    return res.data
  },

  setMinimizedPanes: async (tabId: number, paneIds: number[], minimized: boolean): Promise<LayoutSnapshot> => {
    const res = await apiPut<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/panes/minimized`, {
      pane_ids: paneIds,
      minimized,
    })
    return res.data
  },

  command: async (tabId: number, op: string, payload: Record<string, unknown> = {}): Promise<LayoutSnapshot> => {
    const res = await apiPost<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/command`, { op, payload })
    return res.data
  },

  movePane: async (tabId: number, paneId: number, direction: 'left' | 'right' | 'up' | 'down'): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'move', { pane_id: paneId, direction })
  },

  movePaneToTab: async (paneId: number, tabId: number): Promise<{ pane_id: number; source_tab_id: number; target_tab_id: number }> => {
    const res = await apiPost<{ data: { pane_id: number; source_tab_id: number; target_tab_id: number } }>(
      `/api/layout/pane/${paneId}/move-to-tab/${tabId}`,
      {},
    )
    return res.data
  },

  resizePane: async (tabId: number, paneId: number, height: number): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'resize_pane', { pane_id: paneId, height })
  },

  resizeColumn: async (tabId: number, columnId: number, width: number): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'resize_column', { column_id: columnId, width })
  },

  drop: async (tabId: number, body: { pane_id: number; column_id: number; row: number; zone: string }): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'drop', body)
  },

  focus: async (tabId: number, paneId: number, clientId?: string): Promise<LayoutFocusUpdate> => {
    const res = await apiPost<{ data: LayoutFocusUpdate }>(`/api/layout/${tabId}/focus`, {
      pane_id: paneId,
      client_id: clientId,
    })
    return res.data
  },

  setMinimized: async (tabId: number, paneId: number, minimized: boolean): Promise<LayoutSnapshot> => {
    const res = await apiPut<{ data: LayoutSnapshot }>(`/api/layout/${tabId}/pane/${paneId}/minimized`, { minimized })
    return res.data
  },

  /** Change a pane's host flags or tiling overlay (float/dock/rect). */
  setPaneState: async (
    tabId: number,
    paneId: number,
    body: { minimized?: boolean; floating?: boolean; rect?: { x: number; y: number; w: number; h: number } },
  ): Promise<LayoutSnapshot> => {
    let snap: LayoutSnapshot | null = null
    if (body.minimized != null) {
      snap = await layoutApi.setMinimized(tabId, paneId, body.minimized)
    }
    if (body.floating === true) {
      snap = await layoutApi.command(tabId, 'float', { pane_id: paneId, rect: body.rect })
    } else if (body.floating === false) {
      snap = await layoutApi.command(tabId, 'dock', { pane_id: paneId })
    } else if (body.rect) {
      snap = await layoutApi.command(tabId, 'set_float_rect', { pane_id: paneId, rect: body.rect })
    }
    return snap ?? layoutApi.get(tabId)
  },

  raisePane: async (tabId: number, paneId: number): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'raise', { pane_id: paneId })
  },

  equalize: async (tabId: number): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'equalize')
  },

  cascade: async (tabId: number): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'cascade')
  },

  tile: async (tabId: number): Promise<LayoutSnapshot> => {
    return layoutApi.command(tabId, 'tile')
  },
}
