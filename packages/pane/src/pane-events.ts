/**
 * Typed pane event helpers.
 *
 * The host listens for these window events to run pane context-menu actions
 * and create panes; panes call these helpers instead of spelling the event
 * names and detail shapes themselves.
 */

export interface PaneActionOptions {
  /** Target path the action applies to (context-menu actions on a row). */
  path?: string
  /** Extra action parameters (e.g. launch state delivered to a focused pane). */
  params?: Record<string, unknown>
}

/** Ask one pane instance to run one of its `pane-action` handlers. */
export function dispatchPaneAction(paneId: number, action: string, options?: PaneActionOptions): void {
  const detail: Record<string, unknown> = { paneId, action }
  if (options?.path !== undefined) detail.path = options.path
  if (options?.params !== undefined) detail.params = options.params
  window.dispatchEvent(new CustomEvent('pane-action', { detail }))
}

export interface PaneNewTileOptions {
  /** Title for the new pane (e.g. the folder it opens). */
  name?: string
  /** Launch parameters passed as the pane's `extra`. */
  params?: Record<string, unknown>
  /** Session to open the pane in; defaults to the focused session. */
  wsId?: number
}

/** Open a new pane in the active tab (the host's `pane:new-tile` event). */
export function openPaneInNewTile(kind: string, options?: PaneNewTileOptions): void {
  const detail: Record<string, unknown> = { kind }
  if (options?.name !== undefined) detail.name = options.name
  if (options?.params !== undefined) detail.params = options.params
  if (options?.wsId !== undefined) detail.wsId = options.wsId
  window.dispatchEvent(new CustomEvent('pane:new-tile', { detail }))
}
