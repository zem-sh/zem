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
  /** Target id for the dialog sidebar search. */
  itemId?: string
}

/**
 * Consistent titled card section for every dialog family.
 *
 * The section owns the vertical rhythm between sections (`pb-4`). Dialog tabs
 * should render sections directly — do not add `space-y-*` around them.
 */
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
  itemId,
}: DialogSectionProps) {
  return (
    <section
      data-dialog-item={itemId}
      className={cn(
        'px-3',
        fullHeight ? 'flex h-full min-h-0 flex-col pb-3' : 'pb-4',
        flush && 'px-0 pb-0 pt-0',
      )}
    >
      <div
        className={cn(
          'px-2 pb-2',
          // The dialog close button is a 40px square inset 4px from the top
          // and right edges. Match its top inset and right clearance so the
          // first header row's actions share its horizontal center line.
          firstSection && !flush && 'pr-9 pt-1',
          flush && 'px-0 pb-2',
        )}
      >
        {/* Title/description and actions share a fixed-height row so the header
            keeps the same baseline whether actions are present or not. */}
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5',
            !flush && 'min-h-10',
          )}
        >
          <div className="min-w-0 flex-1">
            <h2 className="text-muted-foreground text-sm leading-5 font-medium">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && (
            <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
              {actions}
            </div>
          )}
        </div>
      </div>
      <div
        data-slot="settings-group"
        className={cn(
          'bg-card p-2 rounded-xl',
          fullHeight && 'flex-1 flex flex-col overflow-hidden min-h-0',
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
  itemId,
  className,
  children,
}: {
  label: string
  description?: string
  htmlFor?: string
  itemId?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div data-dialog-item={itemId} className={cn('flex items-center justify-between gap-3 p-1 rounded-lg', className)}>
      <div className="min-w-0 flex-1">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm leading-5">{label}</label>
        ) : (
          <h3 className="text-sm leading-5">{label}</h3>
        )}
        {description && (
          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{description}</span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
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
      <ColorPickerTrigger className="w-45 justify-start rounded-lg bg-transparent px-2.5 py-0 dark:bg-input/30 dark:hover:bg-input/50">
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
