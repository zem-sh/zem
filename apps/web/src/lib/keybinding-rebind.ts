import { useCallback } from 'react'
import {
  formatSeq, seqToSpec, findSequenceConflicts, describeConflicts, type Binding,
} from '@zem-sh/keybinding'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useToast } from '@/components/toast-provider'
import { getKeybindingEngine } from './keybinding-init'

/**
 * Rebind / reset handlers for one binding, shared by the settings panel and the
 * keybindings help dialog so both behave identically.
 *
 * Recording goes through the keystroke-capture modal. A sequence that clashes
 * with another binding in the same scope raises a conflict toast carrying a
 * "Bind anyway" action, because the clash may be intentional. Prefix clashes
 * are reported too: the engine now holds a binding that is a prefix of another
 * until the sequence timeout, so both stay reachable but the shorter one gets
 * slower.
 */
export function useRebind(binding: Binding) {
  const engine = getKeybindingEngine()
  const showKeyCapture = useDialogStore(s => s.showKeyCapture)
  const setBinding = useKeymapStore(s => s.setBinding)
  const resetBinding = useKeymapStore(s => s.resetBinding)
  const { showToast } = useToast()

  const rebind = useCallback(async () => {
    const recorded = await showKeyCapture({
      label: binding.description,
      current: binding.keys,
    })
    if (!recorded) return
    const pretty = formatSeq(recorded).join('')
    const conflicts = findSequenceConflicts(engine.registry.all(), {
      id: binding.id,
      scope: binding.scope,
      keys: recorded,
    })
    if (conflicts.length > 0) {
      showToast({
        title: 'Keybinding conflict',
        description: describeConflicts(conflicts, pretty).join(' '),
        status: 'error',
        action: {
          label: 'Bind anyway',
          onClick: () => setBinding(binding.id, seqToSpec(recorded)),
        },
      })
      return
    }
    setBinding(binding.id, seqToSpec(recorded))
  }, [binding, engine, showKeyCapture, setBinding, showToast])

  const reset = useCallback(() => {
    resetBinding(binding.id)
  }, [binding.id, resetBinding])

  return { rebind, reset }
}
