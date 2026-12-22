import { useEffect, useRef, useState, useCallback } from 'react'
import { useDialogStore } from '@/store/dialog-store'
import { getKeybindingEngine, LEADER, updateLeader } from '@/lib/keybinding-init'
import { useLeaderStore } from '@/store/leader-store'
import { eventToChord, isStandaloneModifier, isLeaderChord, formatSeq, resolveLeaderConfig, type KeySeq } from '@zem-sh/keybinding'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  Button,
  Kbd,
  KbdGroup,
} from '@zem-sh/ui'

/**
 * Keystroke-capture modal, mounted once in __root.tsx beside ConfirmDialog and
 * TextEditDialog and driven imperatively via `showKeyCapture()`.
 *
 * The engine's keydown listener sits on `window` in the capture phase, so it
 * runs before anything this dialog attaches. While recording we suspend the
 * engine outright (suspend()/resume()) — otherwise the shortcut the user is
 * trying to record would fire instead of being captured. The recorder's own
 * listener also attaches at capture and calls stopImmediatePropagation() so no
 * other capture-phase handler (the engine's included, were it ever re-enabled)
 * can react to the key being recorded.
 *
 * `e.key === 'Escape'` cancels (matching the other dialogs' Escape-to-close);
 * lone modifier presses are ignored unless the caller allows them (leader
 * capture does, so Control/Meta/Alt/Shift are recordable).
 *
 * Two recording modes:
 *  - Single chord: a first stroke that is not the leader is recorded as-is and
 *    the user confirms with Save (or presses again to replace it).
 *  - Multi-chord: a first stroke *is* the leader opens a sequence; subsequent
 *    chords append, and the sequence auto-commits after the 750ms idle timeout
 *    (matching the engine's own sequence window). Save commits early.
 */
const IDLE_COMMIT_MS = 750

export function KeyCaptureDialog() {
  const { keyCapture, closeKeyCapture } = useDialogStore()
  const [recorded, setRecorded] = useState<KeySeq>([])
  const engine = getKeybindingEngine()
  // Use the current leader from the store, falling back to LEADER
  const currentLeader = useLeaderStore((s) => s.leaderKey)
  const leaderKeys = currentLeader.length > 0 ? currentLeader : LEADER
  const leaderCfg = resolveLeaderConfig({ keys: leaderKeys })
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // `useCallback` snapshots the recorded state by closure; commit through the ref
  // (synced every render) so the idle timer resolves what's actually recorded
  // rather than whatever React last handed the callback.
  const recordedRef = useRef<KeySeq>([])
  recordedRef.current = recorded
  const closeRef = useRef(closeKeyCapture)
  closeRef.current = closeKeyCapture

  const clearTimeout_ = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const commit = useCallback(() => {
    clearTimeout_()
    const seq = recordedRef.current
    if (seq.length > 0) closeKeyCapture(seq)
  }, [clearTimeout_, closeKeyCapture])

  useEffect(() => {
    if (!keyCapture.open) return
    setRecorded([])
    engine.suspend()
    return () => {
      clearTimeout_()
      engine.resume()
    }
  }, [keyCapture.open, engine, clearTimeout_])

  const onKeyDown = useCallback((e: KeyboardEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.key === 'Escape') {
      clearTimeout_()
      closeRef.current(null)
      return
    }
    if (isStandaloneModifier(e) && !keyCapture.allowModifiers) return
    const chord = eventToChord(e)
    const prev = recordedRef.current

    // Single-chord captures (leader keys) replace on every stroke. Otherwise
    // the first stroke decides the mode: a leader chord opens a multi-chord
    // sequence; anything else records a single chord (retapping replaces it).
    const isOpeningSequence = !keyCapture.singleChord && prev.length === 0 && isLeaderChord(chord, leaderCfg)
    const inSequence = !keyCapture.singleChord && prev.length > 0
    const next = isOpeningSequence || inSequence ? [...prev, chord] : [chord]
    setRecorded(next)
    recordedRef.current = next

    // Only multi-chord sequences auto-commit, on the idle timeout: a sprint of
    // chords ending in pause means "the sequence is done". Single chords wait
    // for Save so the user can review them — auto-committing after 750ms would
    // surprise-rebind on every accidental tap.
    if (next.length > 1) {
      clearTimeout_()
      timerRef.current = setTimeout(() => {
        const seq = recordedRef.current
        if (seq.length > 0) closeRef.current(seq)
      }, IDLE_COMMIT_MS)
    } else {
      clearTimeout_()
    }
  }, [clearTimeout_, leaderCfg, keyCapture.allowModifiers, keyCapture.singleChord])

  useEffect(() => {
    if (!keyCapture.open) return
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [keyCapture.open, onKeyDown])

  const handleCancel = useCallback(() => {
    clearTimeout_()
    closeKeyCapture(null)
  }, [clearTimeout_, closeKeyCapture])

  return (
    <Dialog open={keyCapture.open} onOpenChange={(o) => { if (!o) handleCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogTitle>Record shortcut</DialogTitle>
        <DialogDescription className="sr-only">{keyCapture.label}</DialogDescription>
        <div className="mb-1 text-xs text-muted-foreground">
          Press the key combination for “{keyCapture.label}”. Press Esc to cancel.
        </div>
        <KbdGroup className="justify-center py-4">
          {recorded.length > 0 ? (
            recorded.map((chord, i) => (
              <span key={i} className="flex items-center gap-1">
                <Kbd className="text-sm">{formatSeq([chord]).join('')}</Kbd>
                {i < recorded.length - 1 && (
                  <span className="text-[10px] text-muted-foreground">then</span>
                )}
              </span>
            ))
          ) : (
            <span className="text-sm text-muted-foreground">Listening…</span>
          )}
        </KbdGroup>
        <DialogFooter>
          <Button variant="ghost" onClick={handleCancel}>Cancel</Button>
          <Button className="w-32" disabled={recorded.length === 0} onClick={commit}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
