import { useMemo } from 'react'
import { formatChord, useRegistrySnapshot, type KeySeq } from '@zem-sh/keybinding'
import { getKeybindingEngine } from './keybinding-init'

/**
 * Render a binding's key sequence as one compact label, e.g. `⌃A › D › D`.
 * Used wherever a menu row hints at the shortcut that runs it, so the hint
 * always follows the current leader, user overrides and platform.
 */
export function formatShortcut(keys: KeySeq): string {
  return keys.map(chord => formatChord(chord).join('')).join(' › ')
}

/**
 * Binding id → formatted shortcut for the current registry snapshot. Menus
 * resolve hints through this so they stay in sync with the live keymap.
 */
export function useBindingShortcuts(): Map<string, string> {
  const { bindings } = useRegistrySnapshot(getKeybindingEngine().registry)
  return useMemo(
    () => new Map(bindings.map(b => [b.id, formatShortcut(b.keys)])),
    [bindings],
  )
}
