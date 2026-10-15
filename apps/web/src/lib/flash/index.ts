// Flash controller: enter/exit "flash" mode. Entering suspends the keybinding
// engine (so plain letters don't fire other shortcuts while labels are live) and
// hands the keyboard to the FlashMode overlay. The engine is reached through the
// `window.__zemKeybindingEngine` bridge to avoid a cycle with keybinding-init.
import type { KeybindingEngine } from '@zem-sh/keybinding'
import { useFlashStore } from '@/store/flash-store'
import { collectFlashTargets } from './labeler'

export type { FlashTarget } from './labeler'
export { activateFlashTarget } from './labeler'

function engine(): KeybindingEngine {
  const e = window.__zemKeybindingEngine
  if (!e) throw new Error('keybinding engine not initialized before flash')
  return e
}

export function startFlash(): void {
  const targets = collectFlashTargets()
  if (targets.length === 0) return
  engine().suspend()
  useFlashStore.getState().begin(targets)
}

export function exitFlash(): void {
  const state = useFlashStore.getState()
  if (!state.active) return
  engine().resume()
  state.end()
}

export function toggleFlash(): void {
  if (useFlashStore.getState().active) exitFlash()
  else startFlash()
}
