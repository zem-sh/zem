import { paneRegistry } from '@zem-sh/pane'

/** Minimal pane shape needed to display its name. */
export interface ResolvablePane {
  /**
   * The pane's display name, resolved server-side (manual user name →
   * addon-set temp name) and sent as `resolved_name`.  The server strips
   * the legacy cross-kind "Terminal" default so that addon-set temp names
   * always surface correctly.
   */
  title?: string | null
  kind: string
}

/**
 * Resolve a pane's visible title.  The server is the single source of truth:
 * `resolved_name` already reflects the correct priority (manual name → addon
 * temp name).  When it is absent the client falls back to the registered pane
 * kind title.
 */
export function resolvePaneTitle(pane: ResolvablePane): string {
  const title = pane.title?.trim()
  if (title) return title

  const registeredTitle = paneRegistry.getTitle(pane.kind)
  return registeredTitle === 'Pane' ? paneName(pane.kind) : registeredTitle
}

/** The pane-name part of a pane id (`<extension id>:<pane name>`). */
export function paneName(paneId: string): string {
  return paneId.slice(paneId.lastIndexOf(':') + 1)
}

/** The extension part of a pane id (`<extension id>:<pane name>`), or ''. */
export function paneAddonId(paneId: string): string {
  const separator = paneId.lastIndexOf(':')
  return separator > 0 ? paneId.slice(0, separator) : ''
}
