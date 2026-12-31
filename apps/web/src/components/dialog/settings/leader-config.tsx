import { useState, useCallback } from 'react'
import { useLeaderStore } from '@/store/leader-store'
import { useDialogStore } from '@/store/dialog-store'
import { useToast } from '@/components/toast-provider'
import { formatChord, chordEquals, type KeyChord } from '@zem-sh/keybinding'
import { Edit03Icon, RotateCcwIcon } from '@hugeicons/core-free-icons'
import { Button, Icon, Kbd, KbdGroup } from '@zem-sh/ui'
import { DialogRow } from '../shared'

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
      allowModifiers: true,
      singleChord: true,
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
    <DialogRow
      label="Leader key"
      itemId="settings-keybindings-leader"
      description="Prefix for multi-chord shortcuts"
    >
      <KbdGroup>
        {leaderKey.map((chord, i) => (
          <Kbd key={i} className="h-6 min-w-6 rounded-md px-2 text-xs">
            {formatChord(chord).join('')}
          </Kbd>
        ))}
      </KbdGroup>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={handleChange}
        disabled={isRecording}
        title={isRecording ? 'Listening...' : 'Change leader key'}
        className="h-6 w-6"
      >
        <Icon icon={Edit03Icon} size="sm" className="text-muted-foreground hover:text-foreground" />
      </Button>
      {!isDefault && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={handleReset}
          title="Reset to default (Ctrl+A)"
          className="h-6 w-6"
        >
          <Icon icon={RotateCcwIcon} size="sm" className="text-muted-foreground hover:text-foreground" />
        </Button>
      )}
    </DialogRow>
  )
}
