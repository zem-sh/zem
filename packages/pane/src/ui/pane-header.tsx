import type { HTMLAttributes } from 'react'

import { cn } from './cn'

/** Top toolbar row of a pane. Panes put their own buttons inside; the host
 *  styles the shell. */
export function PaneHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="pane-header"
      className={cn('flex items-center gap-1 p-2 shrink-0 min-w-0', className)}
      {...props}
    />
  )
}

/** A pill-shaped title / info slot inside a PaneHeader (e.g. for preview file path, title, or search). */
export function PaneHeaderTitle({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="pane-header-title"
      className={cn(
        'flex-1 min-w-0 flex items-center justify-between gap-2 overflow-hidden text-xs p-2 rounded-lg border border-border dark:bg-input/20',
        className,
      )}
      {...props}
    />
  )
}

export const PaneHeaderPill = PaneHeaderTitle

