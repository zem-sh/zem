import type { HTMLAttributes } from 'react'

import { cn } from './cn'

/** Bottom status row of a pane. Panes put their own metrics inside; the host
 *  styles the shell. */
export function PaneFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="pane-footer"
      className={cn(
        'shrink-0 p-2 font-medium text-muted-foreground flex items-center gap-2 border-t border-border min-w-0',
        className,
      )}
      {...props}
    />
  )
}

/** A pill-shaped metric chip for a PaneFooter. */
export function PaneFooterPill({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="pane-footer-pill"
      className={cn(
        'inline-flex shrink-0 items-center px-2 py-1 text-foreground/70 rounded-xl border border-border dark:bg-input/20',
        className,
      )}
      {...props}
    />
  )
}
