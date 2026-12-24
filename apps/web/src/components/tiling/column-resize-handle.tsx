export function ColumnResizeHandle({
  leftPct,
  wsIdx,
  columnId,
  startWidth,
  onResizeStart,
}: {
  leftPct: number
  wsIdx: number
  columnId: number
  startWidth: number
  onResizeStart: (e: React.PointerEvent, wsIdx: number, columnId: number, startWidth: number) => void
}) {
  return (
    <div
      className="pointer-events-auto absolute top-2 bottom-4 w-2 cursor-col-resize z-20 hover:bg-white/5 transition-colors rounded touch-none"
      style={{ left: `calc(${leftPct}% - 8px)` }}
      onPointerDown={e => {
        e.preventDefault()
        onResizeStart(e, wsIdx, columnId, startWidth)
      }}
    />
  )
}
