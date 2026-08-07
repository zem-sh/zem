/** Minimal pane shape needed to display its name. */
export interface ResolvablePane {
  /**
   * The pane's display name, resolved server-side (manual user name →
   * addon-set temp name) and sent as `resolved_name`. Empty when the server
   * has nothing to show — the client falls back to the pane kind only.
   */
  title?: string | null
  kind: string
}

/**
 * The name a pane is displayed with. The server is the single source of
 * truth — it resolves the manual user name against the addon-set temp name
 * (agents, connections, open notes) and sends the result; the client displays
 * it verbatim. There is no further resolution here: no live meta registry, no
 * per-pane resolver, no cwd fallback.
 */
export function resolvePaneTitle(pane: ResolvablePane): string {
  return pane.title || pane.kind
}
