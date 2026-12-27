import { useRef, type ReactNode } from 'react'
import { RefreshIcon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { cssColorToHex, DialogSection, DialogRow } from '../shared'
import {
  Button,
  Icon,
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
  /** Selected session color, owned by the General tab's shared Save action. */
  value: SessionColor
  onChange: (color: SessionColor) => void
  /** Shared General tab actions (Save) shown in this first section header. */
  actions?: ReactNode
}

function colorLabel(value: SessionColor): string {
  if (value === null) return 'Default'
  if (value === TRANSPARENT) return 'Transparent'
  return cssColorToHex(value) || value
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
      value={cssColorToHex(lastColorRef.current) || lastColorRef.current}
      onValueChange={onChange}
      defaultFormat="hex"
    >
      <ColorPickerTrigger className="w-45 min-w-0 overflow-hidden justify-start rounded-lg bg-transparent px-2.5 py-0 dark:bg-input/30 dark:hover:bg-input/50">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              'size-4 shrink-0 rounded border border-border',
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
          <span className="truncate">{colorLabel(value)}</span>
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

export function AppearanceTab({ value, onChange, actions }: AppearanceTabProps) {
  return (
    <DialogSection
      title="APPEARANCE"
      firstSection
      description="The session color is used as the background of this session in the sidebar."
      actions={actions}
    >
      <DialogRow
        label="Color"
        itemId="session-general-color"
        description="Pick a background color or keep the default surface"
      >
        <div className="flex items-center gap-2">
          {value !== null && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onChange(null)}
              aria-label="Reset color to default"
              title="Reset to default color"
            >
              <Icon icon={RefreshIcon} size="md" />
            </Button>
          )}
          <SessionColorPicker value={value} onChange={onChange} />
        </div>
      </DialogRow>
    </DialogSection>
  )
}
