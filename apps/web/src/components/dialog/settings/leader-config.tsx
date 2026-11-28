import { useState, useCallback } from 'react'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Button } from '@/components/ui/button'
import { useLeaderStore } from '@/store/leader-store'
import { useDialogStore } from '@/store/dialog-store'
import { useToast } from '@/components/toast-provider'
import { eventToChord, isStandaloneModifier, formatChord, chordEquals, type KeyChord } from '@zem-sh/keybinding'
import { HugeiconsIcon } from '@hugeicons/react'
import { PencilIcon, RotateCcwIcon } from '@hugeicons/core-free-icons'

const DEFAULT_LEADER: KeyChord[] = [{ key: 'a', ctrl: true }]

function isDefaultLeader(chords: KeyChord[]): boolean {
  if (chords.length !== DEFAULT_LEADER.length) return false
  return chords.every((c, i) => chordEquals(c, DEFAULT_LEADER[i]!))
}

export function LeaderConfig() {
  const { leaderKey, setLeaderKey } = useLeaderStore()
  const showKeyCapture = useDialogStore(s => s.showKeyCapture)
  const { showToast } = useToast()
  const [isRecording, setIsRecording] = useState(false)

  const handleChange = useCallback(async () => {
    setIsRecording(true)
    const recorded = await showKeyCapture({
      label: 'Leader key',
      current: leaderKey,
    })
    setIsRecording(false)
    if (!recorded) return

    // Only allow single-chord leader keys for simplicity
    if (recorded.length !== 1) {
      showToast({
        title: 'Invalid leader',
        description: 'Leader key must be a single chord (e.g., Space, Ctrl+Shift+L)',
        status: 'error',
      })
      return
    }

    const chord = recorded[0]
    // Disallow standalone modifiers as leader
    if (isStandaloneModifier({ key: chord.key, ctrl: chord.ctrl, meta: chord.meta, alt: chord.alt, shift: chord.shift } as any)) {
      showToast({
        title: 'Invalid leader',
        description: 'Leader key cannot be a standalone modifier (Ctrl, Shift, Alt, Meta)',
        status: 'error',
      })
      return
    }

    setLeaderKey(recorded)
    showToast({
      title: 'Leader key updated',
      description: `Leader is now ${formatChord(recorded[0]).join('')}`,
      status: 'success',
    })
  }, [leaderKey, setLeaderKey, showKeyCapture, showToast])

  const handleReset = useCallback(() => {
    setLeaderKey(DEFAULT_LEADER)
    showToast({
      title: 'Leader key reset',
      description: 'Leader restored to Ctrl+A',
      status: 'success',
    })
  }, [setLeaderKey, showToast])

  const isDefault = isDefaultLeader(leaderKey)

  return (
    <div className="flex items-center justify-between py-2 px-1 hover:bg-muted/30 rounded-lg transition-colors group">
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-foreground">Leader key</span>
        <span className="text-[10px] text-muted-foreground">(prefix for multi-chord shortcuts)</span>
      </div>
      <div className="flex items-center gap-1">
        <div className="bg-background/40 px-1.5 py-0.5 rounded border border-border/40">
          <KbdGroup>
            {leaderKey.map((chord, i) => (
              <Kbd key={i}>{formatChord(chord).join('')}</Kbd>
            ))}
          </KbdGroup>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={handleChange}
          disabled={isRecording}
          title={isRecording ? 'Listening...' : 'Change leader key'}
          className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <HugeiconsIcon icon={PencilIcon} className="size-3 text-muted-foreground hover:text-foreground" />
        </Button>
        {!isDefault && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={handleReset}
            title="Reset to default (Ctrl+A)"
            className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <HugeiconsIcon icon={RotateCcwIcon} className="size-3 text-muted-foreground hover:text-foreground" />
          </Button>
        )}
      </div>
    </div>
  )
}