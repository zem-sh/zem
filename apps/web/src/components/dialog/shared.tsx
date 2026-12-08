import { cn } from '@/lib/utils'
import { LoadingIndicator } from '@/components/loading-indicator'
import {
  Separator,
  ColorPicker,
  ColorPickerTrigger,
  ColorPickerContent,
  ColorPickerArea,
  ColorPickerHueSlider,
  ColorPickerAlphaSlider,
  ColorPickerSwatch,
  ColorPickerEyeDropper,
  ColorPickerFormatSelect,
  ColorPickerInput,
} from '@zem-sh/ui'

export const borderSizeLabels: Record<string, string> = {
  '0': 'None',
  '1': 'Thin',
  '2': 'Normal',
  '3': 'Thick',
}

interface DialogSectionProps {
  title: string
  description?: string
  children: React.ReactNode
  className?: string
  actions?: React.ReactNode
  loading?: boolean
  fullHeight?: boolean
  firstSection?: boolean
  /** Drop the section's own padding, for a caller that already pads its container. */
  flush?: boolean
}

/** Consistent titled card section for every dialog family. */
export function DialogSection({
  title,
  description,
  children,
  className,
  actions,
  loading,
  fullHeight,
  firstSection = false,
  flush = false,
}: DialogSectionProps) {
  return (
    <section className={cn('px-3', fullHeight && 'flex flex-col h-full pb-3', flush && 'px-0')}>
      <div className={cn('flex items-start justify-between p-2 overflow-hidden', firstSection && 'mr-5', flush && 'p-0')}>
        <div className="min-w-0">
          <h2 className="text-muted-foreground text-[11px] py-1.5">{title}</h2>
          {description && (
            <p className="text-[10px] text-muted-foreground -mt-0.5">{description}</p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      <div
        className={cn(
          'bg-card p-2 rounded-xl space-y-3',
          fullHeight ? 'flex-1 flex flex-col overflow-hidden min-h-0' : 'mb-6',
          flush && 'p-0',
          className,
        )}
      >
        {loading ? (
          <div className="flex items-center justify-center p-8">
            <LoadingIndicator size="md" />
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  )
}

/** Label-and-control row shared by simple settings and configuration forms. */
export function DialogRow({
  label,
  description,
  htmlFor,
  children,
}: {
  label: string
  description?: string
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex p-1 justify-between items-center gap-3">
      <div className="min-w-0">
        {htmlFor ? <label htmlFor={htmlFor} className="text-sm">{label}</label> : <h3 className="text-sm">{label}</h3>}
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </div>
      {children}
    </div>
  )
}

export function DialogSeparator() {
  return <Separator className="my-1" />
}

export function cssColorToHex(cssColor: string): string {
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

export function ColorPickerField({
  value,
  onChange,
  themeVar = '--card',
}: {
  value: string
  onChange: (hex: string) => void
  themeVar?: string
}) {
  const displayValue = resolveColorValue(value, themeVar)
  return (
    <ColorPicker value={displayValue} onValueChange={onChange} defaultFormat="hex">
      <ColorPickerTrigger className="h-8 w-45 justify-start rounded-lg bg-transparent px-2.5 py-0 dark:bg-input/30 dark:hover:bg-input/50">
        <span className="flex items-center gap-2">
          <ColorPickerSwatch className="size-4" />
          {value || 'default'}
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
