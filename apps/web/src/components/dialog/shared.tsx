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
          'pl-2 pb-2',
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

const UNPARSEABLE_COLOR = '#010203'

function toHexByte(n: number): string {
  return n.toString(16).padStart(2, '0')
}

function expandShortHex(hex: string): string {
  const raw = hex.slice(1)
  if (raw.length === 3 || raw.length === 4) {
    return `#${[...raw].map(ch => ch + ch).join('')}`
  }
  return hex
}

/** Convert any CSS color the browser can paint into `#rrggbb` or `#rrggbbaa`. */
export function cssColorToHex(cssColor: string): string {
  const trimmed = cssColor.trim()
  if (!trimmed) return ''
  if (/^#([a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(trimmed)) {
    return expandShortHex(trimmed).toLowerCase()
  }
  if (typeof document === 'undefined' || !document.body) return ''

  const probe = document.createElement('div')
  probe.style.color = trimmed
  if (!probe.style.color) return ''
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  if (!computed) return ''

  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return ''
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = UNPARSEABLE_COLOR
  ctx.fillStyle = computed
  if (ctx.fillStyle === UNPARSEABLE_COLOR && computed !== 'rgb(1, 2, 3)' && computed !== UNPARSEABLE_COLOR) {
    return ''
  }
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
  const hex = `#${toHexByte(r ?? 0)}${toHexByte(g ?? 0)}${toHexByte(b ?? 0)}`
  return (a ?? 255) < 255 ? `${hex}${toHexByte(a ?? 0)}` : hex
}

function getThemeColor(varName: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
  if (!value) return ''
  return cssColorToHex(value) || value
}

function resolveColorValue(value: string | undefined, themeVar: string): string {
  const raw = value && value.trim() ? value.trim() : getThemeColor(themeVar)
  if (!raw) return ''
  return cssColorToHex(raw) || raw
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
  const custom = Boolean(value && value.trim())
  const displayValue = resolveColorValue(value, themeVar)
  const label = custom ? displayValue || value : 'default'
  return (
    <ColorPicker value={displayValue} onValueChange={onChange} defaultFormat="hex">
      <ColorPickerTrigger className="w-45 min-w-0 overflow-hidden justify-start rounded-lg bg-transparent px-2.5 py-0 dark:bg-input/30 dark:hover:bg-input/50">
        <span className="flex min-w-0 items-center gap-2">
          <ColorPickerSwatch className="size-4 shrink-0" />
          <span className="truncate">{label}</span>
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
