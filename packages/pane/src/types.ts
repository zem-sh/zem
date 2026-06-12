import type { ComponentType } from 'react'

export interface PaneComponentProps {
  paneId: number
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
  contextMenuActions?: (paneId: number, targetPath?: string) => PaneContextMenuAction[]
  registerKeyboardShortcuts?: () => PaneKeyboardShortcut[]
  onConfigChange?: (config: Record<string, unknown>) => void
  serialize?: (paneId: number) => Record<string, unknown> | undefined
  deserialize?: (paneId: number, data: Record<string, unknown>) => void
}
