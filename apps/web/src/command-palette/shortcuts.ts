import { useMemo } from 'react'
import { useRegistrySnapshot } from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { formatShortcut } from '@/lib/keybinding-format'

/**
 * Binding id → formatted shortcut, built once per registry snapshot.
 *
 * The palette used to run `bindings.find(...)` once per item per rebuild; a
 * map makes it one lookup.
 */
export function useShortcutMap(): Map<string, string> {
  const engine = getKeybindingEngine()
  const { bindings } = useRegistrySnapshot(engine.registry)
  return useMemo(() => {
    const map = new Map<string, string>()
    for (const binding of bindings) map.set(binding.id, formatShortcut(binding.keys))
    return map
  }, [bindings])
}
