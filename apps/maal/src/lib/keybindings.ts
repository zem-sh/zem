import { getShortcutsByGroup } from '@/lib/shortcuts'

export interface Keybinding {
  keys: string[]
  description: string
}

export interface KeybindingGroup {
  label: string
  bindings: Keybinding[]
}

export function getKeybindingGroups(): KeybindingGroup[] {
  const groups = getShortcutsByGroup()

  // Add sidebar shortcut (handled by sidebar.tsx, not in the registry)
  const globalGroup = groups.find(g => g.label === 'Global')
  if (globalGroup) {
    globalGroup.bindings.push({ keys: ['⌘', 'B'], description: 'Toggle sidebar' })
  }

  return groups
}
