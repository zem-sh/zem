import { paneRegistry, PaneViewRenderer, usePane } from '@zem-sh/pane'
import type { PaneKind } from '@/store/layout-store'

export type { PaneKind }
export { PaneViewRenderer, usePane, paneRegistry }

export const DEFAULT_PANE_KIND: PaneKind = paneRegistry.defaultPaneId
