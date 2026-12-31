import { useEffect, useMemo, useRef, useState } from 'react'
import { usePendingSequence, formatChord, type KeyChord } from '@zem-sh/keybinding'
import { useSettingsStore } from '@/store/settings-store'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { cn } from '@/lib/utils'
import { Kbd } from '@zem-sh/ui'

/** A chord keycap. `variant` separates what was already typed from what can
 *  come next, so the hint reads left-to-right without a text label. */
function HintKey({
  chord,
  variant = 'next',
}: {
  chord: KeyChord
  variant?: 'pressed' | 'next'
}) {
  return (
    <Kbd
      className={cn(
        'h-5 min-w-5 shrink-0 rounded-md px-1.5 text-[10px] leading-none',
        variant === 'pressed'
          ? 'bg-foreground/10 font-semibold text-foreground'
          : 'bg-input/30 text-muted-foreground',
      )}
    >
      {formatChord(chord).join('')}
    </Kbd>
  )
}

/** Thin vertical rule between the typed prefix and its continuations. */
function HintDivider() {
  return <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
}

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

  const interactive = {
    role: 'button' as const,
    tabIndex: 0,
    onClick: () => engine.exitTransientModes(),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        engine.exitTransientModes()
      }
    },
  }

  if (buffer.length === 0) {
    return (
      <div
        {...interactive}
        className="fixed bottom-8 left-1/2 z-50 flex max-w-[calc(var(--app-vw)_-_2rem)] -translate-x-1/2 cursor-pointer flex-wrap items-center justify-center gap-x-2 gap-y-1.5 rounded-2xl bg-red-500/90 px-3 py-2 text-left text-sm font-bold text-white shadow-lg ring-1 ring-red-400/40 backdrop-blur-sm select-none"
        aria-label="Dismiss keybinding sequence"
      >
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider">
          Unknown sequence
        </span>
        <span className="flex max-w-full flex-wrap items-center justify-center gap-1">
          {unknown!.map((chord, i) => (
            <Kbd
              key={i}
              className="h-5 min-w-5 rounded-md bg-foreground px-1.5 text-[10px] leading-none font-bold text-red-500"
            >
              {formatChord(chord).join('')}
            </Kbd>
          ))}
        </span>
      </div>
    )
  }

  if (hintMode === 'full') {
    return (
      <div
        {...interactive}
        className="fixed bottom-8 left-1/2 z-50 flex max-h-[calc(36vh/var(--app-zoom))] w-[calc(var(--app-vw)*0.9)] -translate-x-1/2 cursor-pointer flex-col items-center gap-2 overflow-y-auto rounded-xl bg-background/95 px-3 py-2.5 text-left shadow-lg ring-1 ring-border/60 backdrop-blur-sm scrollbar-none select-none"
        aria-label="Exit keybinding mode"
      >
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
          {buffer.map((chord, i) => (
            <HintKey key={i} chord={chord} variant="pressed" />
          ))}
          {nextBindings.length > 0 && <HintDivider />}
        </div>
        {nextBindings.length > 0 && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-1.5">
            {nextBindings.map(({ chord, descriptions }) => (
              <span
                key={`${formatChord(chord).join('')}-${descriptions.join('|')}`}
                className="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-muted/60 py-1 pl-1 pr-2 text-[10px] text-muted-foreground"
              >
                <HintKey chord={chord} />
                <span className="min-w-0 truncate leading-4">{descriptions.join(' / ')}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      {...interactive}
      className="fixed bottom-8 left-1/2 z-50 flex max-w-[min(calc(var(--app-vw)_-_2rem),34rem)] -translate-x-1/2 cursor-pointer flex-wrap items-center justify-center gap-1.5 rounded-xl bg-background/95 px-2.5 py-2 text-left shadow-lg ring-1 ring-border/60 backdrop-blur-sm select-none"
      aria-label="Exit keybinding mode"
    >
      {buffer.map((chord, i) => (
        <HintKey key={i} chord={chord} variant="pressed" />
      ))}
      {next.length > 0 && <HintDivider />}
      {next.map((chord, i) => (
        <HintKey key={i} chord={chord} />
      ))}
    </div>
  )
}
