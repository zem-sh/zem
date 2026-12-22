import * as React from 'react'
import { cn } from './cn'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea data-slot="textarea" {...props} className={cn(
      'min-h-10 w-full min-w-0 rounded-md border border-input bg-background px-4 py-2 text-xs/relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20',
      className,
    )} />
  )
}

export { Textarea }
