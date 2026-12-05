import { useCallback } from 'react'
import { formatSeq, seqEquals, seqToSpec, type Binding } from '@zem-sh/keybinding'
import { useDialogStore } from '@/store/dialog-store'
import { useKeymapStore } from '@/store/keymap-store'
import { useToast } from '@/components/toast-provider'
import { getKeybindingEngine } from './keybinding-init'

/**
 * Rebind / reset handlers for one binding, shared by the settings panel and the
 * keybindings help dialog so both behave identically.
 *
 * Recording goes through the keystroke-capture modal. A sequence that another
 * binding in the same scope already claims raises a conflict toast carrying a
 * "Bind anyway" action, because the clash may be intentional.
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
    const clashes = engine.registry
      .all()
      .filter(b => b.id !== binding.id && b.scope === binding.scope && seqEquals(b.keys, recorded))
      .map(b => b.description)
    if (clashes.length > 0) {
      showToast({
        title: 'Keybinding conflict',
        description: `${pretty} is already bound to "${clashes.join('", "')}".`,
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
