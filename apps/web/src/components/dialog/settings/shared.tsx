import { Separator } from '@/components/ui/separator'
import { ColorPicker, ColorPickerTrigger, ColorPickerContent, ColorPickerArea, ColorPickerHueSlider, ColorPickerAlphaSlider, ColorPickerSwatch, ColorPickerEyeDropper, ColorPickerFormatSelect, ColorPickerInput } from '@/components/ui/color-picker'

export const borderSizeLabels: Record<string, string> = { '0': 'None', '1': 'Thin', '2': 'Normal', '3': 'Thick' }

export function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h1 className="text-muted-foreground  pb-3 px-2 overflow-hidden text-[11px]">{title}</h1>
      <div className="bg-card border border-border p-2 mb-6 rounded-xl space-y-3">
        {children}
      </div>
    </div>
  )
}

export function SettingsItem({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <>
      <div className="flex p-2 justify-between items-center">
        <div>
          <h2 className="text-xs font-semibold">{label}</h2>
          {description && (
            <span className="text-xs text-muted-foreground">{description}</span>
          )}
        </div>
        {children}
      </div>
    </>
  )
}

export function SettingsSeparator() {
  return <Separator className="my-1" />
}

function cssColorToHex(cssColor: string): string {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillStyle = cssColor
  const computed = ctx.fillStyle
  if (computed.startsWith('#')) return computed
  const m = computed.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) return ''
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(+m[1])}${toHex(+m[2])}${toHex(+m[3])}`
}

function getThemeColor(varName: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
  if (!value) return ''
  if (value.startsWith('#')) return value
  return cssColorToHex(value)
}

function resolveColorValue(value: string | undefined, themeVar: string): string {
  if (value && value.trim()) return value
  return getThemeColor(themeVar)
}

export function ColorPickerField({ value, onChange, themeVar = '--card' }: { value: string; onChange: (hex: string) => void; themeVar?: string }) {
  const displayValue = resolveColorValue(value, themeVar)
  return (
    <ColorPicker
      value={displayValue}
      onValueChange={onChange}
      defaultFormat="hex"
    >
      <div className="flex items-center gap-3">
        <ColorPickerTrigger>
          <button
            className="flex items-center gap-2 px-3"
          >
            <ColorPickerSwatch className="size-4" />
            {value || 'default'}
          </button>
        </ColorPickerTrigger>
      </div>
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
