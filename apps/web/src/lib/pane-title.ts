import { paneRegistry, paneMetaRegistry, usePaneMeta } from '@zem/pane'

/** Minimal pane shape needed to resolve its displayed name. */
export interface ResolvablePane {
  id: number
  /** The user-set manual name from the server (empty when unset). */
  title?: string | null
  kind: string
  /** Persisted pane params/extra (used by the pane's own resolver). */
  extra?: Record<string, unknown>
  cwd?: string | null
}

/**
 * Resolve the name a pane should be displayed with. The user-set manual name
 * always wins; otherwise the pane itself resolves its name (a live value it
 * pushed via `paneMetaRegistry`, then a pure `resolveTitle` from its persisted
 * params); finally the pane's static descriptor title, its cwd, or its kind.
 */
export function resolvePaneTitle(pane: ResolvablePane): string {
  if (pane.title) return pane.title

  const metaTitle = paneMetaRegistry.get(pane.id)?.title
  if (typeof metaTitle === 'string' && metaTitle) return metaTitle

  const descriptor = paneRegistry.get(pane.kind)
  const dynamic = descriptor?.resolveTitle?.(pane.extra)
  if (dynamic) return dynamic

  if (descriptor?.title) return descriptor.title
  if (pane.cwd) return pane.cwd
  return pane.kind
}

/** Reactive variant of {@link resolvePaneTitle} — re-renders when the pane
 *  pushes a new live title (e.g. the notes pane opening a different note). */
export function useResolvedPaneTitle(pane: ResolvablePane): string {
  usePaneMeta(pane.id)
  return resolvePaneTitle(pane)
}
