import type { PaneKind } from '@/store/tiling-store'
import { TerminalPane } from './terminal-pane'

export type { PaneKind }
export { TerminalPane } from './terminal-pane'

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
    default:
      return <TerminalPane key={paneId} id={paneId} isFocused={isFocused} />
  }
}
