import { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import {
  ColorPicker,
  ColorPickerTrigger,
  ColorPickerContent,
  ColorPickerArea,
  ColorPickerHueSlider,
  ColorPickerAlphaSlider,
  ColorPickerEyeDropper,
  ColorPickerFormatSelect,
  ColorPickerInput,
} from '@/components/ui/color-picker'
import { updateProject } from '@/lib/queries'
import { DialogSection, DialogRow } from '../shared'

const FALLBACK_COLOR = '#3b82f6'

interface AppearanceTabProps {
  projectId: number
  currentColor: string | null
  onColorChange?: (color: string | null) => void
}

function ProjectColorPicker({
  value,
  onChange,
}: {
  value: string | null
  onChange: (value: string) => void
}) {
  const isDefault = value === null || value === 'transparent'
  // Keep the picker on the last concrete color while Default is selected.
  const lastColorRef = useRef(
    value && value !== 'transparent' ? value : FALLBACK_COLOR,
  )
  if (value && value !== 'transparent') lastColorRef.current = value
  return (
    <ColorPicker
      value={lastColorRef.current}
      onValueChange={onChange}
      defaultFormat="hex"
    >
      <ColorPickerTrigger>
        <span className="flex items-center gap-2 px-3">
          <span
            className="size-4 rounded border border-border"
            style={
              isDefault
                ? {
                    backgroundImage:
                      'repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%) 0% 50% / 8px 8px',
                  }
                : { backgroundColor: value }
            }
          />
          {isDefault ? 'Choose color' : value}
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

export function AppearanceTab({ projectId, currentColor, onColorChange }: AppearanceTabProps) {
  const normalizedCurrentColor = currentColor === 'transparent' ? null : currentColor
  const [color, setColor] = useState<string | null>(normalizedCurrentColor)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setColor(normalizedCurrentColor)
  }, [normalizedCurrentColor])

  const hasChanges = color !== normalizedCurrentColor

  const handleSave = async () => {
    setSaving(true)
    try {
      // An empty string clears the color server-side. The default is a
      // transparent background (the sidebar shows through).
      await updateProject(projectId, undefined, undefined, undefined, undefined, undefined, color ?? '')
      onColorChange?.(color)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogSection
      title="APPEARANCE"
      description="The project color is used as the background of this project in the sidebar."
      actions={
        <Button onClick={handleSave} variant="outline" disabled={!hasChanges || saving}>
          {saving ? 'Saving...' : 'Save'}
        </Button>
      }
    >
      <DialogRow label="Color" description="Set a background color for this project in the sidebar">
        <div className="flex items-center gap-2">
          <ProjectColorPicker value={color} onChange={setColor} />
          <Button
            variant={color === null ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setColor(null)}
          >
            Default
          </Button>
        </div>
      </DialogRow>
    </DialogSection>
  )
}
