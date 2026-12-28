import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@zem-sh/ui'
import { updateSession } from '@/lib/queries'
import { AppearanceTab } from './appearance'
import { DirectoryTab, type DirectoryTabHandle } from './directory'
import { LayoutTab } from './layout'

interface GeneralTabProps {
  sessionId: number
  currentColor: string | null
  onColorChange?: (color: string | null) => void
  currentDefaultLayout?: string | null
  onDefaultLayoutChange?: (layoutType: string | null) => void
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
  currentDefaultLayout = null,
  onDefaultLayoutChange,
  currentCwd,
  resolvedCwd,
  onResolvedCwdChange,
}: GeneralTabProps) {
  const [color, setColor] = useState<string | null>(currentColor)
  const [defaultLayout, setDefaultLayout] = useState<string | null>(currentDefaultLayout)
  const [saving, setSaving] = useState(false)
  const [directoryState, setDirectoryState] = useState<DirectoryState>({
    hasChanges: false,
    saving: false,
  })
  const directoryRef = useRef<DirectoryTabHandle>(null)

  useEffect(() => {
    setColor(currentColor)
  }, [currentColor])

  useEffect(() => {
    setDefaultLayout(currentDefaultLayout)
  }, [currentDefaultLayout])

  const handleDirectoryState = useCallback((state: DirectoryState) => {
    setDirectoryState(state)
  }, [])

  const colorChanged = color !== currentColor
  const defaultLayoutChanged = defaultLayout !== currentDefaultLayout
  const canSave = colorChanged || defaultLayoutChanged || directoryState.hasChanges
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
      if (defaultLayoutChanged) {
        // An empty string clears the override back to the server default.
        await updateSession(
          sessionId,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          defaultLayout ?? '',
        )
        onDefaultLayoutChange?.(defaultLayout)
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
      <LayoutTab
        value={defaultLayout}
        onChange={setDefaultLayout}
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
