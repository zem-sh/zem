import { cn } from '@/lib/utils'

/**
 * Horizontal drag handle that resizes a pane against the next pane in its
 * column.
 *
 * `overlay` sits on the bottom edge of a desktop tile; `bar` is a
 * touch-friendly row rendered between stacked panes in a mobile column, where
 * there is no free edge to overlay.
 */
export function PaneResizeHandle({
  paneId,
  columnId,
  variant = 'overlay',
  onResizeStart,
}: {
  paneId: number
  columnId: number
  variant?: 'overlay' | 'bar'
  onResizeStart: (e: React.PointerEvent, paneId: number, columnId: number) => void
}) {
  const bar = variant === 'bar'
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize pane"
      className={cn(
        'z-20 shrink-0 cursor-row-resize touch-none',
        bar
          ? 'flex h-6 items-center justify-center'
          : 'absolute bottom-0 left-2 right-4 h-2 rounded transition-colors hover:bg-white/5',
      )}
      onPointerDown={e => {
        e.preventDefault()
        e.stopPropagation()
        onResizeStart(e, paneId, columnId)
      }}
    >
      {bar && <span className="h-1 w-10 rounded-full bg-foreground/25" />}
    </div>
  )
}
