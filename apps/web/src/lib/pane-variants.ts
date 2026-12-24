import type { AddonPaneVariant } from '@/lib/api'
import { usePaneVariantsStore } from '@/store/pane-variants-store'

/** Where a pane creation event inserts the new pane. */
export type PanePlacement = 'tile' | 'right' | 'split-down'

const PLACEMENT_EVENT: Record<PanePlacement, string> = {
  tile: 'pane:new-tile',
  right: 'pane:new-tile-right',
  'split-down': 'pane:split-down',
}

/** Effective variants per qualified pane id, as served by the server catalog. */
export function usePaneVariants(): Record<string, AddonPaneVariant[]> {
  return usePaneVariantsStore(s => s.variants)
}

/** Snapshot for non-React callers (context menu builders). */
export function getPaneVariants(paneId: string): AddonPaneVariant[] {
  return usePaneVariantsStore.getState().variants[paneId] ?? []
}

/** Open a pane (or one of its variants) through the host pane-creation events. */
export function openPane(
  paneId: string,
  options?: { placement?: PanePlacement; params?: Record<string, unknown>; wsId?: number },
): void {
  const detail: Record<string, unknown> = { kind: paneId }
  if (options?.params) detail.params = options.params
  if (options?.wsId != null) detail.wsId = options.wsId
  window.dispatchEvent(new CustomEvent(PLACEMENT_EVENT[options?.placement ?? 'tile'], { detail }))
}

/**
 * Open a pane variant. Its params are stored as `extra.launch`, the same
 * shape launch presets produce, so the addon's pane code handles them.
 */
export function openPaneVariant(
  paneId: string,
  variant: AddonPaneVariant,
  options?: { placement?: PanePlacement; wsId?: number },
): void {
  openPane(paneId, { ...options, params: { launch: variant.params } })
}
