import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@zem-sh/ui'
import { updateSession } from '@/lib/queries'
import { AppearanceTab } from './appearance'
import { DirectoryTab, type DirectoryTabHandle } from './directory'

interface GeneralTabProps {
  sessionId: number
  currentColor: string | null
  onColorChange?: (color: string | null) => void
  currentCwd: string | null
  resolvedCwd: string | null
  onResolvedCwdChange?: (resolvedCwd: string | null) => void
}

interface DirectoryState {
  hasChanges: boolean
  saving: boolean
}

/**
 * General tab: appearance and directory share one Save button so a session's
 * color and working directory are committed together.
 */
export function GeneralTab({
  sessionId,
  currentColor,
  onColorChange,
  currentCwd,
  resolvedCwd,
  onResolvedCwdChange,
}: GeneralTabProps) {
  const [color, setColor] = useState<string | null>(currentColor)
  const [saving, setSaving] = useState(false)
  const [directoryState, setDirectoryState] = useState<DirectoryState>({
    hasChanges: false,
    saving: false,
  })
  const directoryRef = useRef<DirectoryTabHandle>(null)

  useEffect(() => {
    setColor(currentColor)
  }, [currentColor])

  const handleDirectoryState = useCallback((state: DirectoryState) => {
    setDirectoryState(state)
  }, [])

  const colorChanged = color !== currentColor
  const canSave = colorChanged || directoryState.hasChanges
  const busy = saving || directoryState.saving

  const handleSave = async () => {
    if (!canSave || busy) return
    setSaving(true)
    try {
      if (colorChanged) {
        // An empty string clears the color server-side, which selects the
        // default surface.
        await updateSession(
          sessionId,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          color ?? '',
        )
        onColorChange?.(color)
      }
      if (directoryState.hasChanges) {
        await directoryRef.current?.save()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <AppearanceTab
        value={color}
        onChange={setColor}
        actions={
          <Button
            onClick={() => void handleSave()}
            variant="outline"
            disabled={!canSave || busy}
          >
            {saving ? 'Saving...' : 'Save'}
          </Button>
        }
      />
      <DirectoryTab
        ref={directoryRef}
        sessionId={sessionId}
        currentCwd={currentCwd}
        resolvedCwd={resolvedCwd}
        onResolvedCwdChange={onResolvedCwdChange}
        onStateChange={handleDirectoryState}
      />
    </>
  )
}
