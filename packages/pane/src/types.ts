import type { ComponentType } from 'react'

export interface PaneComponentProps {
  paneUuid: string
  isFocused: boolean
  sessionId?: string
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
  contextMenuActions?: (paneUuid: string, targetPath?: string) => PaneContextMenuAction[]
}
