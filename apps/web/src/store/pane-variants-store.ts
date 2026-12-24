import { create } from 'zustand'
import type { AddonPaneVariant } from '@/lib/api'

/**
 * Launch variants declared by the server's addon catalog, keyed by qualified
 * pane id. Populated together with the pane catalog in pane-setup, so menus,
 * the command palette and context menus read one snapshot without fetching.
 */
interface PaneVariantsState {
  variants: Record<string, AddonPaneVariant[]>
  setVariants: (variants: Record<string, AddonPaneVariant[]>) => void
}

const EMPTY: Record<string, AddonPaneVariant[]> = {}

export const usePaneVariantsStore = create<PaneVariantsState>((set) => ({
  variants: EMPTY,
  setVariants: (variants) => set({ variants }),
}))

/** Replace the variant map from a freshly synced addon catalog. */
export function setAddonPaneVariants(
  addons: ReadonlyArray<{ panes?: Array<{ id: string; variants?: AddonPaneVariant[] }> }>,
): void {
  const variants: Record<string, AddonPaneVariant[]> = {}
  for (const addon of addons) {
    for (const pane of addon.panes ?? []) {
      if (pane.variants?.length) variants[pane.id] = pane.variants
    }
  }
  usePaneVariantsStore.getState().setVariants(variants)
}
