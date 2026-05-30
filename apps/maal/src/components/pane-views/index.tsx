import type { PaneKind } from '@/store/tiling-store'
import { TerminalPane } from './terminal-pane'
import { ExplorerPane } from './file-explorer-pane'
import { usePane } from './use-pane'

export type { PaneKind }
export { TerminalPane } from './terminal-pane'
export { ExplorerPane } from './file-explorer-pane'
export { usePane }

export const DEFAULT_PANE_KIND: PaneKind = 'terminal'

interface PaneViewRendererProps {
  kind: PaneKind
  paneId: number
  isFocused: boolean
}

export function PaneViewRenderer({ kind, paneId, isFocused }: PaneViewRendererProps) {
  switch (kind) {
    case 'terminal':
      return <TerminalPane key={paneId} id={paneId} isFocused={isFocused} />
    case 'explorer':
      return <ExplorerPane key={paneId} id={paneId} isFocused={isFocused} />
    default:
      return <TerminalPane key={paneId} id={paneId} isFocused={isFocused} />
  }
}
