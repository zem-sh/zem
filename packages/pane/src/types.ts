import type { ComponentType } from 'react'

export interface PaneComponentProps {
  paneId: number
  isFocused: boolean
  sessionId?: string
  params?: Record<string, unknown>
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

export interface PaneSettingsSelectField {
  type: 'select'
  key: string
  label: string
  description?: string
  value: string
  options: { value: string; label: string }[]
  optionsLoader?: () => Promise<{ value: string; label: string }[]>
  disabled?: boolean
  onChange: (value: string) => void
}

export interface PaneSettingsToggleField {
  type: 'toggle'
  key: string
  label: string
  description?: string
  value: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}

export interface PaneSettingsNumberField {
  type: 'number'
  key: string
  label: string
  description?: string
  value: number
  min: number
  max: number
  disabled?: boolean
  onChange: (value: number) => void
}

export interface PaneSettingsTextField {
  type: 'text'
  key: string
  label: string
  description?: string
  value: string
  placeholder?: string
  disabled?: boolean
  onChange: (value: string) => void
}

export interface PaneSettingsActionField {
  type: 'action'
  key: string
  label: string
  description?: string
  disabled?: boolean
  onAction: () => void
}

export type PaneSettingsField =
  | PaneSettingsSelectField
  | PaneSettingsToggleField
  | PaneSettingsNumberField
  | PaneSettingsTextField
  | PaneSettingsActionField

export interface PaneSettingsGroup {
  title: string
  fields: PaneSettingsField[]
}

export interface PaneSettingsSchema {
  groups: PaneSettingsGroup[]
  subscribe?: (listener: () => void) => () => void
  getSnapshot?: () => unknown
}

export type PaneLaunchField = PaneSettingsField

export interface PaneLaunchSchema {
  fields: PaneLaunchField[]
}

export interface PaneDescriptor {
  kind: string
  title: string
  icon: ComponentType<{ className?: string }>
  component: ComponentType<PaneComponentProps>
  settingsSchema?: PaneSettingsSchema
  launchSchema?: PaneLaunchSchema
  contextMenuActions?: (paneId: number, targetPath?: string) => PaneContextMenuAction[]
  registerKeyboardShortcuts?: () => PaneKeyboardShortcut[]
  onConfigChange?: (config: Record<string, unknown>) => void
  serialize?: (paneId: number) => Record<string, unknown> | undefined
  deserialize?: (paneId: number, data: Record<string, unknown>) => void
}
