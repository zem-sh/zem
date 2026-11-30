import * as React from 'react'
import { cn } from './cn'

function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input {...props} data-slot="checkbox" type="checkbox" className={cn(
      'size-3.5 shrink-0 rounded border border-input accent-primary outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:outline-destructive',
      className,
    )} />
  )
}

export { Checkbox }
