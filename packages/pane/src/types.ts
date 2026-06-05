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

export interface PaneKeyboardShortcut {
  key: string
  meta?: boolean
  shift?: boolean
  description: string
  action: () => void
}

export interface PaneDescriptor {
  kind: string
  title: string
  icon: ComponentType<{ className?: string }>
  component: ComponentType<PaneComponentProps>
  contextMenuActions?: (paneUuid: string, targetPath?: string) => PaneContextMenuAction[]
  registerKeyboardShortcuts?: () => PaneKeyboardShortcut[]
  onConfigChange?: (config: Record<string, unknown>) => void
  serialize?: (paneUuid: string) => Record<string, unknown> | undefined
  deserialize?: (paneUuid: string, data: Record<string, unknown>) => void
}
