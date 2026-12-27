import { insetTileLeft, type TilingSpacing } from '@/types/tiling'

export function ColumnResizeHandle({
  leftPct,
  wsIdx,
  columnId,
  startWidth,
  onResizeStart,
  pinned = false,
  spacing,
}: {
  leftPct: number
  wsIdx: number
  columnId: number
  startWidth: number
  onResizeStart: (e: React.PointerEvent, wsIdx: number, columnId: number, startWidth: number) => void
  pinned?: boolean
  spacing: TilingSpacing
}) {
  return (
    <div
      className={`pointer-events-auto absolute top-2 bottom-4 w-2 cursor-col-resize rounded touch-none ${pinned ? 'z-30' : 'z-20'}`}
      data-pinned={pinned ? '' : undefined}
      style={{
        left: `calc(${insetTileLeft(leftPct, spacing)} - 8px)`,
        top: spacing.outerTop + 8,
        bottom: spacing.outerBottom + 16,
      }}
      onPointerDown={e => {
        e.preventDefault()
        onResizeStart(e, wsIdx, columnId, startWidth)
      }}
    />
  )
}
