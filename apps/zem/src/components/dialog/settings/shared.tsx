import { Separator } from '@/components/ui/separator'
import { ColorPicker, ColorPickerTrigger, ColorPickerContent, ColorPickerArea, ColorPickerHueSlider, ColorPickerAlphaSlider, ColorPickerSwatch, ColorPickerEyeDropper, ColorPickerFormatSelect, ColorPickerInput } from '@/components/ui/color-picker'
import { Button } from '@/components/ui/button'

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

export function ColorPickerField({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const displayValue = value || '#000000'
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
