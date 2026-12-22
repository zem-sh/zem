import { MinusIcon, PlusIcon } from '@hugeicons/core-free-icons'

import { cn } from './cn'
import { Icon } from './icon'

interface NumberInputProps {
  value: number
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  onChange: (value: number) => void
  className?: string
  'aria-label'?: string
}

/** Integer field with decrement and increment buttons, styled like Input. */
function NumberInput({
  value,
  min = -Infinity,
  max = Infinity,
  step = 1,
  disabled,
  onChange,
  className,
  'aria-label': ariaLabel,
}: NumberInputProps) {
  const setValue = (next: number) => {
    if (Number.isFinite(next)) onChange(Math.max(min, Math.min(max, Math.round(next))))
  }

  return (
    <div
      data-slot="number-input"
      className={cn(
        'flex h-10 w-45 items-center rounded-lg bg-input/30 text-sm transition-colors focus-within:ring-1 focus-within:ring-ring/50',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <button
        type="button"
        aria-label="Decrease"
        disabled={disabled}
        onClick={() => setValue(value - step)}
        className="flex size-10 shrink-0 items-center justify-center rounded-l-lg text-muted-foreground transition-colors hover:bg-input/50 hover:text-foreground disabled:cursor-not-allowed"
      >
        <Icon icon={MinusIcon} size="sm" />
      </button>
      <input
        type="number"
        min={Number.isFinite(min) ? min : undefined}
        max={Number.isFinite(max) ? max : undefined}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => setValue(Number(e.target.value))}
        className="h-full min-w-0 flex-1 bg-transparent text-center text-sm tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        aria-label="Increase"
        disabled={disabled}
        onClick={() => setValue(value + step)}
        className="flex size-10 shrink-0 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:bg-input/50 hover:text-foreground disabled:cursor-not-allowed"
      >
        <Icon icon={PlusIcon} size="sm" />
      </button>
    </div>
  )
}

export { NumberInput, type NumberInputProps }
