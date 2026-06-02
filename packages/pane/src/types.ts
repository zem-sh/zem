import type { ComponentType } from 'react'

export interface PaneComponentProps {
  id: number
  isFocused: boolean
  sessionId?: string
  paneUuid?: string
}

export interface PaneContextMenuAction {
  label: string
  shortcut?: string
  action: () => void
}

export interface PaneDescriptor {
  kind: string
  title: string
  icon: ComponentType<{ className?: string }>
  component: ComponentType<PaneComponentProps>
  contextMenuActions?: (paneId: number) => PaneContextMenuAction[]
}
