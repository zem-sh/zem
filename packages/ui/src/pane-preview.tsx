import type { HTMLAttributes } from 'react'

import { cn } from './cn'

export interface PanePreviewProps extends HTMLAttributes<HTMLDivElement> {
  expanded?: boolean
  fullscreen?: boolean
}

/** Docked or full-page preview container inside a pane (e.g. file preview or diff viewer). */
export function PanePreview({
  className,
  style,
  expanded,
  fullscreen,
  ...props
}: PanePreviewProps) {
  const isFullscreen = expanded || fullscreen
  return (
    <div
      data-slot="pane-preview"
      className={cn(
        fullscreen
          ? 'flex-1 flex flex-col bg-background min-h-0'
          : 'bg-muted/20 border-t border-border flex flex-col min-h-0',
        !fullscreen && isFullscreen && 'flex-1',
        className,
      )}
      style={style}
      {...props}
    />
  )
}

/** Content body of a PanePreview, filling remaining space with overflow handling. */
export function PanePreviewBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="pane-preview-body"
      className={cn('flex-1 min-h-0 overflow-hidden', className)}
      {...props}
    />
  )
}
