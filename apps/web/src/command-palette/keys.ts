// ─── Keyboard ownership ───────────────────────────────────────────────────────
// While the palette is open it owns the keyboard: the engine listens on window
// in the capture phase, so without standing it down a pane-local binding (or the
// leader chord) claims keys the palette needs — `ctrl+a` cannot even select the
// query. Suspending also drops a half-typed leader sequence.
//
// The cost of suspension is that the toggle chord can no longer close the
// palette, so it is matched here against the binding's *effective* keys (user
// overrides included) with the engine's own sequence timeout.

import { useEffect } from 'react'
import {
  DEFAULT_SEQUENCE_TIMEOUT_MS,
  chordEquals,
  eventToChord,
} from '@zem-sh/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'

const TOGGLE_BINDING_ID = 'global:command-palette'

/** Stand the engine down for as long as the palette is mounted. */
export function useEngineSuspension(): void {
  useEffect(() => {
    const engine = getKeybindingEngine()
    engine.suspend()
    return () => engine.resume()
  }, [])
}

/** Close the palette with the same chord that opened it. */
export function useToggleChord(onToggle: () => void): void {
  useEffect(() => {
    const keys = getKeybindingEngine().registry.get(TOGGLE_BINDING_ID)?.keys ?? []
    if (keys.length === 0) return

    let step = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const reset = () => {
      step = 0
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      // Something upstream already claimed this chord.
      if (e.defaultPrevented) return
      const expected = keys[step]
      if (expected === undefined || !chordEquals(eventToChord(e), expected)) {
        reset()
        return
      }
      if (step === keys.length - 1) {
        // The last chord must not also land in the query.
        e.preventDefault()
        e.stopPropagation()
        reset()
        onToggle()
        return
      }
      step += 1
      timer = setTimeout(reset, DEFAULT_SEQUENCE_TIMEOUT_MS)
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      reset()
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [onToggle])
}
