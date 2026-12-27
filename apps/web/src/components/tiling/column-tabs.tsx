import { paneRegistry } from '@zem-sh/pane'
import { Icon } from '@zem-sh/ui'
import { cn } from '@/lib/utils'
import { resolvePaneTitle } from '@/lib/pane-title'
import type { Pane } from '@/store/layout-store'
import { insetTileLeft, type TilingSpacing } from '@/types/tiling'

export function ColumnTabs({
  panes,
  activePaneId,
  leftPct,
  pinned,
  spacing,
  onFocus,
}: {
  panes: Pane[]
  activePaneId: number
  leftPct: number
  widthPct?: number
  pinned?: boolean
  spacing: TilingSpacing
  onFocus: (paneId: number) => void
}) {
  if (panes.length < 2) return null
  return (
    <div
      className="pointer-events-auto absolute top-1 z-30 flex max-w-10 flex-col gap-0.5 overflow-y-auto"
      style={{
        left: `calc(${insetTileLeft(leftPct, spacing)} + 4px)`,
        top: spacing.outerTop + 4,
        transform: pinned ? undefined : 'translateX(calc(-1 * var(--grid-scroll-x, 0px)))',
        maxHeight: `calc(100% - ${spacing.outerTop + spacing.outerBottom + 8}px)`,
      }}
    >
      {panes.map(pane => {
        const active = pane.id === activePaneId
        const icon = paneRegistry.getIcon(pane.kind)
        return (
          <button
            key={pane.id}
            type="button"
            title={resolvePaneTitle(pane)}
            aria-label={resolvePaneTitle(pane)}
            aria-pressed={active}
            onClick={() => onFocus(pane.id)}
            className={cn(
              'flex size-6 items-center justify-center rounded-md border text-muted-foreground',
              active
                ? 'border-border bg-background text-foreground'
                : 'border-transparent bg-background/70 hover:bg-background',
            )}
          >
            {icon ? <Icon icon={icon} size="sm" /> : <span className="text-xs">{pane.rowIndex + 1}</span>}
          </button>
        )
      })}
    </div>
  )
}
