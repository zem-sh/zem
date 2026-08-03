import { useEffect, useRef, useState } from 'react'
import { usePendingSequence, formatChord, type KeyChord } from '@zem/keybinding'
import { getKeybindingEngine } from '@/lib/keybinding-init'
import { Kbd, KbdGroup } from '@/components/ui/kbd'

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
    if (buffer.length > 0) setUnknown(null)
  }, [buffer])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  if (buffer.length === 0 && unknown === null) return null

  if (buffer.length === 0) {
    return (
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-red-500/30 bg-background/95 px-3 py-1.5 shadow-lg backdrop-blur-sm">
        <span className="text-[10px] font-medium text-red-400 uppercase tracking-wider">Unknown sequence</span>
        <KbdGroup>
          {unknown!.map((chord, i) => (
            <Kbd key={i} className="border border-red-500/30 bg-red-500/10 text-red-400">
              {formatChord(chord).join('')}
            </Kbd>
          ))}
        </KbdGroup>
      </div>
    )
  }

  const next = engine.nextChords(buffer)

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-background/95 px-3 py-1.5 shadow-lg backdrop-blur-sm">
      <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Sequence</span>
      <KbdGroup>
        {buffer.map((chord, i) => (
          <span key={i} className="flex items-center gap-1">
            <Kbd>{formatChord(chord).join('')}</Kbd>
            {i < buffer.length - 1 && <span className="text-[10px] text-muted-foreground">then</span>}
          </span>
        ))}
      </KbdGroup>
      {next.length > 0 && (
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          then:
          {next.map((chord, i) => (
            <Kbd key={i} className="opacity-70">{formatChord(chord).join('')}</Kbd>
          ))}
        </span>
      )}
    </div>
  )
}
