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
import { DialogSection, DialogRow, DialogSeparator } from '../shared'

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
  const isTransparent = value === null || value === 'transparent'
  // Keep the picker on the last concrete color. Feeding it a fallback when the
  // selection becomes Default/Transparent would make the controlled picker
  // emit that fallback back to the parent, making transparency impossible.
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
              isTransparent
                ? {
                    backgroundImage:
                      'repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%) 0% 50% / 8px 8px',
                  }
                : { backgroundColor: value }
            }
          />
          {value === null ? 'Default' : isTransparent ? 'Transparent' : value}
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
  const [color, setColor] = useState<string | null>(currentColor)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setColor(currentColor)
  }, [currentColor])

  const hasChanges = color !== currentColor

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
      <DialogRow label="Background" description="Default is transparent; pick a color to fill the project background">
        <div className="flex items-center gap-2">
          <Button
            variant={color === null ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setColor(null)}
          >
            Default
          </Button>
          <Button
            variant={color === 'transparent' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setColor('transparent')}
          >
            Transparent
          </Button>
        </div>
      </DialogRow>
      <DialogSeparator />
      <DialogRow label="Custom Color" description="Pick any color to override the options above">
        <ProjectColorPicker value={color} onChange={setColor} />
      </DialogRow>
    </DialogSection>
  )
}
