import { useState, useEffect, useRef } from 'react'
import { updateSession } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { DialogSection, DialogRow } from '../shared'
import {
  Button,
  ColorPicker,
  ColorPickerTrigger,
  ColorPickerContent,
  ColorPickerArea,
  ColorPickerHueSlider,
  ColorPickerAlphaSlider,
  ColorPickerEyeDropper,
  ColorPickerFormatSelect,
  ColorPickerInput,
} from '@zem-sh/ui'

const FALLBACK_COLOR = '#3b82f6'
const TRANSPARENT = 'transparent'

/**
 * Session color values:
 * - `null` — the default surface (`bg-foreground/5`)
 * - `"transparent"` — no background at all, the sidebar shows through
 * - anything else — a CSS color, alpha included
 */
type SessionColor = string | null

interface AppearanceTabProps {
  sessionId: number
  currentColor: string | null
  onColorChange?: (color: string | null) => void
}

function colorLabel(value: SessionColor): string {
  if (value === null) return 'Default'
  if (value === TRANSPARENT) return 'Transparent'
  return value
}

function SessionColorPicker({
  value,
  onChange,
}: {
  value: SessionColor
  onChange: (value: string) => void
}) {
  const isColor = value !== null && value !== TRANSPARENT
  // Keep the picker on the last concrete color while Default or Transparent is selected.
  const lastColorRef = useRef(
    value !== null && value !== TRANSPARENT ? value : FALLBACK_COLOR,
  )
  if (isColor) lastColorRef.current = value
  return (
    <ColorPicker
      value={lastColorRef.current}
      onValueChange={onChange}
      defaultFormat="hex"
    >
      <ColorPickerTrigger className="w-45 justify-start rounded-lg bg-transparent px-2.5 py-0 dark:bg-input/30 dark:hover:bg-input/50">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              'size-4 rounded border border-border',
              value === null && 'bg-foreground/5',
            )}
            style={
              value === TRANSPARENT
                ? {
                    backgroundImage:
                      'repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%) 0% 50% / 8px 8px',
                  }
                : isColor
                  ? { backgroundColor: value }
                  : undefined
            }
          />
          {colorLabel(value)}
        </span>
      </ColorPickerTrigger>
      <ColorPickerContent>
        <ColorPickerArea />
        <div className="flex items-center gap-2">
          <ColorPickerEyeDropper />
          <div className="flex flex-1 flex-col gap-2">
            <ColorPickerHueSlider />
            <ColorPickerAlphaSlider />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ColorPickerFormatSelect />
          <ColorPickerInput />
        </div>
      </ColorPickerContent>
    </ColorPicker>
  )
}

export function AppearanceTab({ sessionId, currentColor, onColorChange }: AppearanceTabProps) {
  const [color, setColor] = useState<SessionColor>(currentColor)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setColor(currentColor)
  }, [currentColor])

  const hasChanges = color !== currentColor

  const handleSave = async () => {
    setSaving(true)
    try {
      // An empty string clears the color server-side, which selects the
      // default surface. `"transparent"` is stored as-is and renders no
      // background at all.
      await updateSession(sessionId, undefined, undefined, undefined, undefined, undefined, color ?? '')
      onColorChange?.(color)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogSection
      title="APPEARANCE"
      firstSection
      description="The session color is used as the background of this session in the sidebar."
      actions={
        <Button onClick={handleSave} variant="outline" disabled={!hasChanges || saving}>
          {saving ? 'Saving...' : 'Save'}
        </Button>
      }
    >
      <DialogRow
        label="Color"
        itemId="session-general-color"
        description="Pick a background color, keep the default surface, or make it transparent"
      >
        <div className="flex items-center gap-2">
          <SessionColorPicker value={color} onChange={setColor} />
          <Button
            variant={color === null ? 'secondary' : 'ghost'}
            onClick={() => setColor(null)}
          >
            Default
          </Button>
          <Button
            variant={color === TRANSPARENT ? 'secondary' : 'ghost'}
            onClick={() => setColor(TRANSPARENT)}
          >
            Transparent
          </Button>
        </div>
      </DialogRow>
    </DialogSection>
  )
}
