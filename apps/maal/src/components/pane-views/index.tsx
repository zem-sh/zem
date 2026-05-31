import { paneRegistry, PaneViewRenderer, usePane } from '@maal/pane'
import type { PaneKind } from '@/store/tiling-store'

export type { PaneKind }
export { PaneViewRenderer, usePane, paneRegistry }

export const DEFAULT_PANE_KIND: PaneKind = paneRegistry.defaultKind
