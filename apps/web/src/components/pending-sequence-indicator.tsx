import { useEffect, useMemo, useRef, useState } from 'react'
import { usePendingSequence, formatChord, type KeyChord } from '@zem-sh/keybinding'
import { useSettingsStore } from '@/store/settings-store'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { Kbd, KbdGroup } from '@zem-sh/ui'

/**
 * On-screen pending-sequence indicator. Appears while a multi-chord sequence is
 * mid-flight (e.g. after pressing the leader): it shows the chords typed so far
 * and the next chords that would complete some binding. When a mid-flight
 * sequence is aborted by a chord that continues nothing, it briefly flashes the
 * failed chords as an "unknown sequence" instead of vanishing silently.
 */
export function PendingSequenceIndicator() {
  const engine = getKeybindingEngine()
  const buffer = usePendingSequence(engine)
  const hintMode = useSettingsStore(s => s.leaderHintMode)
  const [unknown, setUnknown] = useState<KeyChord[] | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return engine.subscribeUnknownSequence((chords) => {
      setUnknown(chords)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setUnknown(null), 1800)
    })
  }, [engine])

  useEffect(() => {
    return engine.subscribeTransientExit(() => {
      setUnknown(null)
      if (timerRef.current) clearTimeout(timerRef.current)
    })
  }, [engine])

  useEffect(() => {
    if (buffer.length > 0) setUnknown(null)
  }, [buffer])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  // The hint walks every active scope's trie. `buffer` is the engine's stable
  // snapshot reference, so this re-runs when the sequence or the hint mode
  // actually changes — not on every status-bar re-render. Declared above the
  // early returns because hooks cannot be conditional.
  const { next, nextBindings } = useMemo(() => {
    if (buffer.length === 0) {
      return {
        next: [] as KeyChord[],
        nextBindings: [] as Array<{ chord: KeyChord; descriptions: string[] }>,
      }
    }
    return {
      next: engine.nextChords(buffer),
      nextBindings:
        hintMode === 'full'
          ? engine.nextBindings(buffer)
          : ([] as Array<{ chord: KeyChord; descriptions: string[] }>),
    }
  }, [engine, buffer, hintMode])

  if (hintMode === 'disabled' || (buffer.length === 0 && unknown === null)) return null

  if (buffer.length === 0) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => engine.exitTransientModes()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            engine.exitTransientModes()
          }
        }}
        className="fixed bottom-8 left-1/2 z-50 flex max-w-[calc(var(--app-vw)_-_2rem)] -translate-x-1/2 cursor-pointer items-center gap-2 rounded-full border border-red-500/30 bg-background/95 px-3 py-1.5 text-left shadow-lg backdrop-blur-sm"
        aria-label="Dismiss keybinding sequence"
      >
        <span className="text-[10px] font-medium text-red-700 dark:text-red-400 uppercase tracking-wider">Unknown sequence</span>
        <KbdGroup>
          {unknown!.map((chord, i) => (
            <Kbd key={i} className="border border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400">
              {formatChord(chord).join('')}
            </Kbd>
          ))}
        </KbdGroup>
      </div>
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => engine.exitTransientModes()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          engine.exitTransientModes()
        }
      }}
      className={`fixed bottom-8 left-1/2 z-50 flex min-w-0 max-w-[calc(var(--app-vw)_-_2rem)] -translate-x-1/2 cursor-pointer items-center gap-2 border border-border bg-background/95 text-left shadow-lg backdrop-blur-sm ${hintMode === 'full' ? 'w-[min(calc(90vw/var(--app-zoom)),54rem)] max-h-[calc(30vh/var(--app-zoom))] flex-wrap justify-center overflow-hidden rounded-xl px-3 py-2' : 'rounded-full px-3 py-1.5'}`}
      aria-label="Exit keybinding mode"
    >
      <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Sequence</span>
      <KbdGroup>
        {buffer.map((chord, i) => (
          <span key={i} className="flex items-center gap-1">
            <Kbd>{formatChord(chord).join('')}</Kbd>
            {i < buffer.length - 1 && <span className="text-[10px] text-muted-foreground">then</span>}
          </span>
        ))}
      </KbdGroup>
      {hintMode === 'full' ? (
        nextBindings.length > 0 && (
          <div className="flex min-w-0 max-w-full flex-1 flex-wrap items-center gap-x-3 gap-y-1 overflow-hidden border-l border-border pl-2">
            {nextBindings.map(({ chord, descriptions }) => (
              <span key={`${formatChord(chord).join('')}-${descriptions.join('|')}`} className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <Kbd className="opacity-80">{formatChord(chord).join('')}</Kbd>
                <span className="truncate">{descriptions.join(' / ')}</span>
              </span>
            ))}
          </div>
        )
      ) : next.length > 0 ? (
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          then:
          {next.map((chord, i) => (
            <Kbd key={i} className="opacity-70">{formatChord(chord).join('')}</Kbd>
          ))}
        </span>
      ) : null}
    </div>
  )
}
